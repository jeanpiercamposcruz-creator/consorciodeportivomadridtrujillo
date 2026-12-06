import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');
const url = new URL(process.env.ERP_SQL_TEST_URL);
assert.equal(url.hostname, '127.0.0.1');
const pool = new Pool({ connectionString: url.href });
const migration = (file) => readFileSync(new URL('../../supabase/migrations/' + file, import.meta.url), 'utf8');
const base = '20261125144823_validar_integridad_asistencias.sql';
const fix = '20261206190000_exigir_asistencia_activa_y_horario.sql';
const insert = (id, alumno, horario) => pool.query(
  'INSERT INTO asistencias (id, fecha, tipo, alumno_id, horario_id) VALUES ($1, CURRENT_DATE, $2, $3, $4)',
  [id, 'A', alumno, horario],
);
const rejects = (promise, message) => assert.rejects(promise, { code: '23514', message });

try {
  await pool.query(`
    CREATE TABLE alumnos (id text PRIMARY KEY, estado text, sede_id text, deporte_id text, fecha_nacimiento date);
    CREATE TABLE horarios (id text PRIMARY KEY, sede_id text, deporte_id text, categoria int, estado text);
    CREATE TABLE horario_profesores (horario_id text, personal_id text);
    CREATE TABLE asistencias (id text PRIMARY KEY, fecha date, tipo text, alumno_id text, personal_id text, horario_id text, asistio boolean, pago_campo boolean);
    INSERT INTO alumnos VALUES ('activo', 'Activo', 'sede-a', 'fut', '2014-06-01'), ('inactivo', 'Inactivo', 'sede-a', 'fut', '2014-06-01');
    INSERT INTO horarios VALUES ('vigente', 'sede-a', 'fut', 2014, 'Activo'), ('pausado', 'sede-a', 'fut', 2014, 'Inactivo'), ('otra-sede', 'sede-b', 'fut', 2014, 'Activo');
  `);
  await pool.query(migration(base));

  // Reproducción previa al arreglo: el trigger original acepta inactivo y sin horario.
  await insert('repro-inactivo', 'inactivo', 'vigente');
  await insert('repro-sin-horario', 'activo', null);
  await insert('repro-horario-inactivo', 'activo', 'pausado');
  await insert('repro-sede-incorrecta', 'activo', 'otra-sede').then(
    () => assert.fail('El trigger original debía rechazar sede incorrecta.'),
    (error) => assert.equal(error.code, '23514'),
  );

  await pool.query('TRUNCATE asistencias');
  await pool.query(migration(fix));
  await insert('valida', 'activo', 'vigente');
  await rejects(insert('inactivo-rechazado', 'inactivo', 'vigente'), 'No se puede tomar asistencia a un alumno inactivo.');
  await rejects(insert('sin-horario-rechazado', 'activo', null), 'La asistencia requiere un horario activo válido.');
  await rejects(insert('horario-inactivo-rechazado', 'activo', 'pausado'), 'La asistencia requiere un horario activo válido.');
  await rejects(insert('sede-rechazada', 'activo', 'otra-sede'), 'El horario de asistencia no corresponde a la sede, deporte y categoría del alumno.');

  await pool.query('TRUNCATE asistencias');
  const results = await Promise.allSettled([
    insert('concurrente-a', 'activo', 'vigente'),
    insert('concurrente-b', 'activo', 'vigente'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected' && result.reason.code === '23505').length, 1);
  console.log('OK: reproducción previa, alumno/horario/sede y unicidad ante concurrencia.');
} finally {
  await pool.end();
}
