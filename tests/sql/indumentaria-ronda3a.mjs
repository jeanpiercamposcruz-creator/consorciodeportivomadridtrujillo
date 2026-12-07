import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');
const pool = new Pool({ connectionString: process.env.ERP_SQL_TEST_URL });
const migration = (file) => readFileSync(new URL('../../supabase/migrations/' + file, import.meta.url), 'utf8');
const venta = (id, overrides = {}) => ({
  id, alumno_id: 'alumno-qa', alumno_nombre: 'QA', sede_id: 'sede-a',
  prenda: 'Polo', talla: 'M', numero: null, fecha_pedido: '2026-12-06',
  fecha_entrega: null, precio_publico: 75, costo_confeccion: 35, estado: 'Activa', ...overrides,
});
const caja = (id, kitId, overrides = {}) => ({
  id, fecha: '2026-12-06', sede_id: 'sede-a', tipo: 'I', concepto: 'Indumentaria',
  detalle: 'alumno-qa', monto: 75, origen: 'kit|' + kitId, ...overrides,
});

try {
  await pool.query(`
    CREATE TABLE sedes (id text PRIMARY KEY);
    CREATE TABLE alumnos (id text PRIMARY KEY);
    CREATE TABLE caja_movimientos (
      id text PRIMARY KEY, fecha date, sede_id text, tipo text, concepto text,
      detalle text, monto numeric, origen text
    );
    CREATE TABLE kits_ventas (
      id text PRIMARY KEY, codigo text, alumno_id text, alumno_nombre text, sede_id text,
      prenda text, talla text, nombre_camiseta text, numero text, fecha_pedido date,
      fecha_entrega date, precio_publico numeric, costo_confeccion numeric,
      estado text NOT NULL DEFAULT 'Activa'
    );
    INSERT INTO sedes VALUES ('sede-a');
    INSERT INTO alumnos VALUES ('alumno-qa');
    CREATE FUNCTION rol_actual() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('erp.rol', true) $$;
    CREATE UNIQUE INDEX caja_kit_origen ON caja_movimientos (origen) WHERE origen LIKE 'kit|%';
    CREATE UNIQUE INDEX caja_reversion_origen ON caja_movimientos (origen) WHERE origen LIKE 'reversion-kit|%';
  `);

  // El trigger anterior y la fila legacy existen antes de las nuevas reglas.
  await pool.query(migration('20261125153256_auditar_anulaciones_indumentaria.sql'));
  await pool.query(migration('20261201220000_inmutabilidad_financiera_ventas_kit.sql'));
  await pool.query(`
    INSERT INTO kits_ventas (id, alumno_id, sede_id, prenda, talla, numero, fecha_pedido, precio_publico, costo_confeccion)
    VALUES ('legacy-kit', 'alumno-qa', 'sede-a', 'Prenda antigua', 'XXL', NULL, NULL, 19.99, 10);
    INSERT INTO caja_movimientos VALUES ('legacy-ingreso', '2023-01-01', 'sede-a', 'I', 'Indumentaria', NULL, 19.99, 'kit|legacy-kit');
  `);
  await pool.query(migration('20261206200000_endurecer_ventas_indumentaria.sql'));
  await pool.query(migration('20261206210000_idempotencia_ventas_y_conciliacion_legacy.sql'));

  const kitId = 'r3a-kit';
  const payload = [
    { name: 'kits_ventas', insert: [venta(kitId)], update: [], delete: [] },
    { name: 'caja_movimientos', insert: [caja('r3a-ingreso', kitId)], update: [], delete: [] },
  ];
  const a = await pool.connect();
  const b = await pool.connect();
  try {
    await Promise.all([a.query("SET erp.rol = 'ADM'"), b.query("SET erp.rol = 'ADM'")]);
    const [primero, segundo] = await Promise.all([
      a.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(payload)]),
      b.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(payload)]),
    ]);
    assert.equal(primero.rowCount, 1);
    assert.equal(segundo.rowCount, 1);
    await a.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(payload)]); // reintento tras respuesta perdida
    assert.equal((await pool.query("SELECT count(*) FROM kits_ventas WHERE id = 'r3a-kit'")).rows[0].count, '1');
    assert.equal((await pool.query("SELECT count(*) FROM caja_movimientos WHERE origen = 'kit|r3a-kit'")).rows[0].count, '1');

    await a.query('BEGIN');
    await b.query('BEGIN');
    const anulacionA = a.query("UPDATE kits_ventas SET estado = 'Anulada' WHERE id = 'r3a-kit'");
    const anulacionB = b.query("UPDATE kits_ventas SET estado = 'Anulada' WHERE id = 'r3a-kit'");
    await anulacionA;
    await a.query('COMMIT');
    await anulacionB;
    await b.query('COMMIT');
    assert.equal((await pool.query("SELECT count(*) FROM caja_movimientos WHERE origen = 'reversion-kit|r3a-kit'")).rows[0].count, '1');
    assert.equal((await pool.query("SELECT estado FROM kits_ventas WHERE id = 'r3a-kit'")).rows[0].estado, 'Anulada');

    await a.query("UPDATE kits_ventas SET estado = 'Anulada' WHERE id = 'legacy-kit'");
    assert.equal((await pool.query("SELECT count(*) FROM caja_movimientos WHERE origen = 'reversion-kit|legacy-kit'")).rows[0].count, '1');
    console.log('OK: dos ADM, número vacío, reintento idempotente, doble anulación única, conciliación y legacy');
  } finally {
    a.release();
    b.release();
  }
} finally {
  await pool.end();
}
