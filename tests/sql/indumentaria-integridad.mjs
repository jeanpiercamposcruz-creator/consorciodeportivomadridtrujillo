import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');
const pool = new Pool({ connectionString: process.env.ERP_SQL_TEST_URL });
const migration = (file) => readFileSync(new URL('../../supabase/migrations/' + file, import.meta.url), 'utf8');
const venta = (db, id, alumno, numero = '77', fechaEntrega = null, talla = 'M') => db.query(`
  INSERT INTO kits_ventas
    (id, alumno_id, alumno_nombre, sede_id, prenda, talla, numero, fecha_pedido,
     fecha_entrega, precio_publico, costo_confeccion)
  VALUES ($1, $2, 'Fixture', 'sede-a', 'Polo', $5, $3, '2026-12-06', $4, 75, 35)
`, [id, alumno, numero, fechaEntrega, talla]);

try {
  await pool.query(`
    CREATE TABLE alumnos (id text PRIMARY KEY, modalidad text, deporte_id text, fecha_nacimiento date);
    CREATE TABLE kits_ventas (
      id text PRIMARY KEY, alumno_id text, alumno_nombre text, sede_id text,
      prenda text, talla text, numero text, fecha_pedido date, fecha_entrega date,
      precio_publico numeric, costo_confeccion numeric, estado text NOT NULL DEFAULT 'Activa'
    );
    INSERT INTO alumnos VALUES
      ('alumno-qa', 'Competitivo', 'fut', '2014-06-15'),
      ('alumno-limite', 'Competitivo', 'fut', '2016-06-15'),
      ('alumno-fuera', 'Competitivo', 'fut', '2017-06-15'),
      ('alumno-otro-deporte', 'Competitivo', 'voley', '2014-06-15');
    GRANT SELECT ON alumnos TO authenticated;
    CREATE FUNCTION rol_actual() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('erp.rol', true) $$;
    ALTER TABLE kits_ventas ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON kits_ventas TO authenticated;
    CREATE POLICY acc_kits_ventas ON kits_ventas FOR ALL TO authenticated
      USING (rol_actual() = 'ADM') WITH CHECK (rol_actual() = 'ADM');
  `);

  // Reproducción previa: el trigger original acepta el duplicado del mismo alumno.
  await pool.query(migration('20261125153731_proteger_numeros_camiseta_competitivo.sql'));
  await venta(pool, 'repro-1', 'alumno-qa');
  await venta(pool, 'repro-2', 'alumno-qa');
  assert.equal((await pool.query('SELECT count(*) FROM kits_ventas')).rows[0].count, '2');
  await pool.query('TRUNCATE kits_ventas');

  await pool.query(migration('20261125172107_validar_importes_ventas_indumentaria.sql'));
  await pool.query(migration('20261206200000_endurecer_ventas_indumentaria.sql'));
  const adm = await pool.connect();
  const noAdm = await pool.connect();
  try {
    await adm.query("SET ROLE authenticated; SET erp.rol = 'ADM'");
    await noAdm.query("SET ROLE authenticated; SET erp.rol = 'REC'");
    await assert.rejects(venta(noAdm, 'sin-permiso', 'alumno-qa'), /row-level security|permission denied/i);
    await noAdm.query("SET erp.rol = 'ADM'");
    await assert.rejects(venta(adm, 'fecha-invalida', 'alumno-qa', '88', '2026-12-05'), /fecha|check/i);
    await assert.rejects(venta(adm, 'talla-invalida', 'alumno-qa', '89', null, 'XXL'), /talla|check/i);
    const resultados = await Promise.allSettled([
      venta(adm, 'concurrente-a', 'alumno-qa'),
      venta(noAdm, 'concurrente-b', 'alumno-qa'),
    ]);
    assert.equal(resultados.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(resultados.filter((x) => x.status === 'rejected').length, 1);
    await assert.rejects(venta(adm, 'duplicada', 'alumno-qa'), { code: '23505' });
    await assert.rejects(venta(adm, 'limite-rechazada', 'alumno-limite'), { code: '23505' });
    await assert.rejects(venta(adm, 'limite-rechazada-2', 'alumno-qa'), { code: '23505' });
    await venta(adm, 'fuera-de-categoria', 'alumno-fuera');
    await venta(adm, 'otra-disciplina', 'alumno-otro-deporte');
    assert.equal((await adm.query('SELECT count(*) FROM kits_ventas')).rows[0].count, '3');
    assert.equal((await adm.query("SELECT count(*) FROM kits_ventas WHERE numero = '77' AND estado = 'Activa'")).rows[0].count, '3');
    console.log('OK: reproducción del duplicado, RLS ADM exclusivo, checks, alumnos distintos, límite ±2 y disciplinas independientes');
  } finally {
    adm.release();
    noAdm.release();
  }
} finally {
  await pool.end();
}
