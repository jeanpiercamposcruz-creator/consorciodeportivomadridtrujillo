import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');
const url = new URL(process.env.ERP_SQL_TEST_URL);
assert.equal(url.hostname, '127.0.0.1');
const pool = new Pool({ connectionString: url.href });
const migration = (file) => readFileSync(new URL('../../supabase/migrations/' + file, import.meta.url), 'utf8');
const base = '20261125144823_validar_integridad_asistencias.sql';
const fix = '20261206190200_exigir_asistencia_activa_y_horario.sql';
const insert = (id, alumno, horario, fecha = 'CURRENT_DATE') => pool.query(
  `INSERT INTO asistencias (id, fecha, tipo, alumno_id, horario_id) VALUES ($1, ${fecha}, $2, $3, $4)`,
  [id, 'A', alumno, horario],
);
const rejects = (promise, message) => assert.rejects(promise, { code: '23514', message });

try {
  await pool.query(`
    CREATE TABLE alumnos (id text PRIMARY KEY, estado text, sede_id text, deporte_id text, fecha_nacimiento date);
    CREATE TABLE horarios (id text PRIMARY KEY, sede_id text, deporte_id text, categoria int, estado text, dia_semana text);
    CREATE TABLE personal (id text PRIMARY KEY, rol text, activo smallint);
    CREATE TABLE horario_profesores (id text PRIMARY KEY, horario_id text, personal_id text);
    CREATE TABLE asistencias (id text PRIMARY KEY, fecha date, tipo text, alumno_id text, personal_id text, horario_id text, asistio boolean, pago_campo boolean);
    INSERT INTO alumnos VALUES ('activo', 'Activo', 'sede-a', 'fut', '2014-06-01'), ('inactivo', 'Inactivo', 'sede-a', 'fut', '2014-06-01');
    INSERT INTO horarios VALUES
      ('vigente', 'sede-a', 'fut', 2014, 'Activo', extract(isodow FROM CURRENT_DATE)::int::text),
      ('pausado', 'sede-a', 'fut', 2014, 'Inactivo', '1'),
      ('otra-sede', 'sede-b', 'fut', 2014, 'Activo', extract(isodow FROM CURRENT_DATE)::int::text),
      ('otro-dia', 'sede-a', 'fut', 2014, 'Activo', CASE extract(isodow FROM CURRENT_DATE)::int WHEN 1 THEN '2' ELSE '1' END);
    INSERT INTO personal VALUES ('ent-activo', 'ENT', 1), ('ent-inactivo', 'ENT', 0), ('no-entrenador', 'ADM', 1);
    INSERT INTO horario_profesores VALUES ('asig-activa', 'vigente', 'ent-activo'), ('asig-inactiva', 'vigente', 'ent-inactivo'), ('asig-no-ent', 'vigente', 'no-entrenador');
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
  await insert('historico', 'activo', 'vigente');
  await pool.query(migration(fix));
  await pool.query("UPDATE alumnos SET estado = 'Inactivo' WHERE id = 'activo'; UPDATE horarios SET estado = 'Inactivo' WHERE id = 'vigente';");
  await pool.query("UPDATE asistencias SET asistio = false WHERE id = 'historico'");
  await pool.query("UPDATE alumnos SET estado = 'Activo' WHERE id = 'activo'; UPDATE horarios SET estado = 'Activo' WHERE id = 'vigente';");
  await rejects(
    pool.query("UPDATE asistencias SET fecha = CURRENT_DATE + 1 WHERE id = 'historico'"),
    'La fecha de asistencia no coincide con el día del horario.',
  );
  await pool.query('TRUNCATE asistencias');
  await insert('valida', 'activo', 'vigente');
  await rejects(insert('inactivo-rechazado', 'inactivo', 'vigente'), 'No se puede tomar asistencia a un alumno inactivo.');
  await rejects(insert('sin-horario-rechazado', 'activo', null), 'La asistencia requiere un horario activo válido.');
  await rejects(insert('horario-inactivo-rechazado', 'activo', 'pausado'), 'La asistencia requiere un horario activo válido.');
  await rejects(insert('sede-rechazada', 'activo', 'otra-sede'), 'El horario de asistencia no corresponde a la sede, deporte y categoría del alumno.');
  await rejects(insert('dia-rechazado', 'activo', 'otro-dia'), 'La fecha de asistencia no coincide con el día del horario.');

  await pool.query("INSERT INTO asistencias (id, fecha, tipo, personal_id, horario_id) VALUES ('personal-valido', CURRENT_DATE, 'P', 'ent-activo', 'vigente')");
  await rejects(pool.query("INSERT INTO asistencias (id, fecha, tipo, personal_id, horario_id) VALUES ('personal-inactivo', CURRENT_DATE, 'P', 'ent-inactivo', 'vigente')"), 'El personal activo debe estar asignado a un horario activo que coincida con la fecha.');
  await rejects(pool.query("INSERT INTO asistencias (id, fecha, tipo, personal_id, horario_id) VALUES ('rol-invalido', CURRENT_DATE, 'P', 'no-entrenador', 'vigente')"), 'El personal activo debe estar asignado a un horario activo que coincida con la fecha.');
  await rejects(pool.query("INSERT INTO asistencias (id, fecha, tipo, personal_id, horario_id) VALUES ('asignacion-ausente', CURRENT_DATE, 'P', 'ent-activo', 'pausado')"), 'El personal activo debe estar asignado a un horario activo que coincida con la fecha.');
  await pool.query('TRUNCATE asistencias');

  // El trigger toma FOR SHARE sobre alumno y horario: la desactivación espera
  // a que la asistencia confirmada termine, y una asistencia posterior a la
  // desactivación debe ver el nuevo estado y rechazarse.
  const alumnoTx = await pool.connect();
  const alumnoDesactiva = await pool.connect();
  try {
    await alumnoTx.query('BEGIN');
    await alumnoTx.query("INSERT INTO asistencias (id, fecha, tipo, alumno_id, horario_id) VALUES ('carrera-alumno', CURRENT_DATE, 'A', 'activo', 'vigente')");
    await alumnoDesactiva.query('BEGIN');
    const cambioAlumno = alumnoDesactiva.query("UPDATE alumnos SET estado = 'Inactivo' WHERE id = 'activo'");
    await assertBloqueada(cambioAlumno, 'La desactivación del alumno debía esperar a la asistencia.');
    await alumnoTx.query('COMMIT');
    await cambioAlumno;
    await alumnoDesactiva.query('COMMIT');
    await rejects(insert('tras-desactivar-alumno', 'activo', 'vigente'), 'No se puede tomar asistencia a un alumno inactivo.');
  } finally {
    await alumnoTx.query('ROLLBACK').catch(() => {});
    await alumnoDesactiva.query('ROLLBACK').catch(() => {});
    alumnoTx.release();
    alumnoDesactiva.release();
  }

  await pool.query("UPDATE alumnos SET estado = 'Activo' WHERE id = 'activo'; TRUNCATE asistencias");
  const horarioTx = await pool.connect();
  const horarioDesactiva = await pool.connect();
  try {
    await horarioTx.query('BEGIN');
    await horarioTx.query("INSERT INTO asistencias (id, fecha, tipo, alumno_id, horario_id) VALUES ('carrera-horario', CURRENT_DATE, 'A', 'activo', 'vigente')");
    await horarioDesactiva.query('BEGIN');
    const cambioHorario = horarioDesactiva.query("UPDATE horarios SET estado = 'Inactivo' WHERE id = 'vigente'");
    await assertBloqueada(cambioHorario, 'La desactivación del horario debía esperar a la asistencia.');
    await horarioTx.query('COMMIT');
    await cambioHorario;
    await horarioDesactiva.query('COMMIT');
    await rejects(insert('tras-desactivar-horario', 'activo', 'vigente'), 'La asistencia requiere un horario activo válido.');
  } finally {
    await horarioTx.query('ROLLBACK').catch(() => {});
    await horarioDesactiva.query('ROLLBACK').catch(() => {});
    horarioTx.release();
    horarioDesactiva.release();
  }

  await pool.query("UPDATE horarios SET estado = 'Activo' WHERE id = 'vigente'; TRUNCATE asistencias");
  const personalTx = await pool.connect();
  const asignacionElimina = await pool.connect();
  try {
    await personalTx.query('BEGIN');
    await personalTx.query("INSERT INTO asistencias (id, fecha, tipo, personal_id, horario_id) VALUES ('carrera-asignacion', CURRENT_DATE, 'P', 'ent-activo', 'vigente')");
    await asignacionElimina.query('BEGIN');
    const cambioAsignacion = asignacionElimina.query("DELETE FROM horario_profesores WHERE id = 'asig-activa'");
    await assertBloqueada(cambioAsignacion, 'La eliminación de asignación debía esperar a la asistencia.');
    await personalTx.query('COMMIT');
    await cambioAsignacion;
    await asignacionElimina.query('COMMIT');
    await rejects(pool.query("INSERT INTO asistencias (id, fecha, tipo, personal_id, horario_id) VALUES ('tras-eliminar-asignacion', CURRENT_DATE, 'P', 'ent-activo', 'vigente')"), 'El personal activo debe estar asignado a un horario activo que coincida con la fecha.');
  } finally {
    await personalTx.query('ROLLBACK').catch(() => {});
    await asignacionElimina.query('ROLLBACK').catch(() => {});
    personalTx.release();
    asignacionElimina.release();
  }

  await pool.query('TRUNCATE asistencias');
  const results = await Promise.allSettled([
    insert('concurrente-a', 'activo', 'vigente'),
    insert('concurrente-b', 'activo', 'vigente'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected' && result.reason.code === '23505').length, 1);
  console.log('OK: alumno/horario/fecha/sede, personal/asignación, estados concurrentes, reproducciones previas y unicidad concurrente.');
} finally {
  await pool.end();
}

async function assertBloqueada(promise, message) {
  const resultado = await Promise.race([
    promise.then(() => 'completa', () => 'rechazada'),
    new Promise((resolve) => setTimeout(() => resolve('espera'), 120)),
  ]);
  assert.equal(resultado, 'espera', message);
}
