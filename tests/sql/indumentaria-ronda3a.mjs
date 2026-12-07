import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');
const pool = new Pool({
  connectionString: process.env.ERP_SQL_TEST_URL,
  connectionTimeoutMillis: 10_000,
  query_timeout: 30_000,
  statement_timeout: 20_000,
  lock_timeout: 10_000,
});
let phase = 'preparación';
const watchdog = setTimeout(() => {
  console.error(`TIMEOUT: indumentaria-ronda3a superó 90 s en fase: ${phase}`);
  process.exit(1);
}, 90_000);
watchdog.unref();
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
  console.log('SQL indumentaria-ronda3a: preparando esquema y migraciones');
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
  phase = 'migraciones de indumentaria';
  await pool.query(migration('20261125153256_auditar_anulaciones_indumentaria.sql'));
  await pool.query(migration('20261201220000_inmutabilidad_financiera_ventas_kit.sql'));
  await pool.query(`
    INSERT INTO kits_ventas (id, alumno_id, sede_id, prenda, talla, numero, fecha_pedido, precio_publico, costo_confeccion)
    VALUES ('legacy-kit', 'alumno-qa', 'sede-a', 'Prenda antigua', 'XXL', NULL, NULL, 19.99, 10);
    INSERT INTO caja_movimientos VALUES ('legacy-ingreso', '2023-01-01', 'sede-a', 'I', 'Indumentaria', NULL, 19.99, 'kit|legacy-kit');
  `);
  await pool.query(migration('20261206200000_endurecer_ventas_indumentaria.sql'));
  await pool.query(migration('20261206210000_idempotencia_ventas_y_conciliacion_legacy.sql'));
  await pool.query(migration('20261207080000_restaurar_snapshot_en_lote_erp.sql'));
  await pool.query(migration('20261207090000_identificar_legacy_kit_y_preservar_upsert.sql'));

  const kitId = 'r3a-kit';
  const payload = [
    { name: 'kits_ventas', insert: [venta(kitId)], update: [], delete: [] },
    { name: 'caja_movimientos', insert: [caja('r3a-ingreso', kitId)], update: [], delete: [] },
  ];
  const a = await pool.connect();
  const b = await pool.connect();
  try {
    phase = 'persistencia concurrente e idempotencia';
    console.log(`SQL indumentaria-ronda3a: fase ${phase}`);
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

    phase = 'anulación concurrente';
    console.log(`SQL indumentaria-ronda3a: fase ${phase}`);
    await a.query('BEGIN');
    // A adquiere primero el bloqueo de fila; B intenta anular mientras A lo
    // conserva. Así la prueba mantiene la carrera real sin elegir al azar qué
    // transacción queda esperando a la otra.
    await a.query("UPDATE kits_ventas SET estado = 'Anulada' WHERE id = 'r3a-kit'");
    await b.query('BEGIN');
    const pidB = Number((await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
    const anulacionB = b.query("UPDATE kits_ventas SET estado = 'Anulada' WHERE id = 'r3a-kit'");
    let bEsperando = false;
    for (let intento = 0; intento < 100; intento++) {
      const actividad = await pool.query(
        "SELECT wait_event_type = 'Lock' AS esperando FROM pg_stat_activity WHERE pid = $1",
        [pidB],
      );
      if (actividad.rows[0]?.esperando) {
        bEsperando = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(bEsperando, true, 'B debe esperar el bloqueo de fila retenido por A.');
    await a.query('COMMIT');
    await anulacionB;
    await b.query('COMMIT');
    assert.equal((await pool.query("SELECT count(*) FROM caja_movimientos WHERE origen = 'reversion-kit|r3a-kit'")).rows[0].count, '1');
    assert.equal((await pool.query("SELECT estado FROM kits_ventas WHERE id = 'r3a-kit'")).rows[0].estado, 'Anulada');

    phase = 'conciliación legacy y venta estricta';
    console.log(`SQL indumentaria-ronda3a: fase ${phase}`);
    const legacyRow = (await pool.query("SELECT to_jsonb(k) AS row FROM kits_ventas k WHERE id = 'legacy-kit'")).rows[0].row;
    legacyRow.estado = 'Anulada';
    await a.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify([
      { name: 'kits_ventas', insert: [], update: [legacyRow], delete: [] },
    ])]);
    assert.equal((await pool.query("SELECT count(*) FROM caja_movimientos WHERE origen = 'reversion-kit|legacy-kit'")).rows[0].count, '1');

    const strictId = 'r3a-new-no-number';
    await a.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify([
      { name: 'kits_ventas', insert: [venta(strictId)], update: [], delete: [] },
      { name: 'caja_movimientos', insert: [caja('r3a-new-income', strictId, { detalle: null })], update: [], delete: [] },
    ])]);
    const strictRow = (await pool.query('SELECT to_jsonb(k) AS row FROM kits_ventas k WHERE id = $1', [strictId])).rows[0].row;
    strictRow.estado = 'Anulada';
    await assert.rejects(
      a.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify([
        { name: 'kits_ventas', insert: [], update: [strictRow], delete: [] },
      ])]),
      /No se puede anular la venta/,
      'Venta nueva sin número debe mantener conciliación estricta'
    );

    const functionDef = (await pool.query("SELECT pg_get_functiondef('public.erp_persistir_lote(jsonb)'::regprocedure) AS def")).rows[0].def;
    for (const guard of ['rol_actual()', '22023', 'PT409', '__expected_finanzas', 'ORDER BY ordinality DESC', 'kits_ventas']) {
      assert.ok(functionDef.includes(guard), `erp_persistir_lote debe conservar guarda ${guard}`);
    }
    const idempotencyDef = migration('20261206210000_idempotencia_ventas_y_conciliacion_legacy.sql');
    const snapshotDef = migration('20261207080000_restaurar_snapshot_en_lote_erp.sql');
    assert.match(idempotencyDef, /ON CONFLICT \(id\) DO NOTHING/);
    assert.match(idempotencyDef, /ORDER BY ordinality DESC/);
    assert.match(snapshotDef, /__expected_finanzas/);
    assert.match(snapshotDef, /ERRCODE = 'PT409'/);
    assert.match(snapshotDef, /ON CONFLICT \(id\) DO NOTHING/);
    assert.match(snapshotDef, /ORDER BY ordinality DESC/);
    assert.match(functionDef, /__expected_finanzas/);
    console.log('OK: idempotencia, anulación legacy por RPC, nueva venta sin número estricta, snapshot y guardas ERP');
  } finally {
    a.release();
    b.release();
  }
} finally {
  clearTimeout(watchdog);
  await pool.end();
}
