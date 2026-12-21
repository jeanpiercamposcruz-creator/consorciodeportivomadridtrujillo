import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para las concurrencias SQL aisladas.');

const id = `QA-HC-R3A-${randomUUID()}`;
const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));
const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const day = String(new Date(`${date}T12:00:00-05:00`).getUTCDay() || 7);
const db = () => new Client({ connectionString: url });
const owner = db();
await owner.connect();
const values = {
  venueA: `${id}-venue-a`, venueB: `${id}-venue-b`, sport: `${id}-sport`,
  coach: `${id}-coach`, scheduleMat: `${id}-mat`, scheduleAtt: `${id}-att`,
  scheduleDelete: `${id}-delete`, scheduleVenueRace: `${id}-venue-race`,
  pupilMat: `${id}-pupil-mat`, pupilAtt: `${id}-pupil-att`,
};
const schedule = (key, venue, category, sport = 'DEP-LOCAL', start = '10:00', end = '11:00') =>
  owner.query(`INSERT INTO public.horarios
    (id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado)
    VALUES ($1,$2,$3,$4,$5,$6,$7,'Activo')`,
  [values[key], venue, sport, category, start, end, day]);
const student = (studentId, scheduleId, category, venue, sport = 'DEP-LOCAL') => [
  studentId, `${category}-06-15`, sport, venue, scheduleId, date,
];
const insertStudent = (conn, args) => conn.query(`INSERT INTO public.alumnos
  (id,nombres,apellidos,fecha_nacimiento,deporte_id,sede_id,horario_id,condicion,modalidad,estado,
   costo_matricula,costo_mensualidad,meses,monto_pagado,fecha_registro)
  VALUES ($1,'QA','Concurrente',$2,$3,$4,$5,'Ninguna','Formativo','Activo',0,0,0,0,$6)`, args);
const ensure = (condition, message) => { if (!condition) throw new Error(message); };
const waitForLock = async (observer, appName) => {
  for (let i = 0; i < 300; i += 1) {
    const result = await observer.query(
      'SELECT wait_event_type FROM pg_stat_activity WHERE application_name=$1', [appName],
    );
    if (result.rows[0]?.wait_event_type === 'Lock') return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`La sesión ${appName} no quedó bloqueada por la operación concurrente.`);
};
const beginNamed = async (name) => {
  const conn = db();
  await conn.connect();
  await conn.query("SELECT set_config('application_name',$1,false)", [name]);
  await conn.query('BEGIN');
  return conn;
};
const capture = async (promise) => {
  try { await promise; return null; } catch (error) { return error; }
};

try {
  const codeA = [...randomUUID().replaceAll('-', '').slice(0, 3)].map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');
  const codeB = [...randomUUID().replaceAll('-', '').slice(0, 3)].map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');
  await owner.query(`INSERT INTO public.sedes (id,nombre,estado,codigo_corto)
    VALUES ($1,'QA Ronda 3A A','Activo',$3),($2,'QA Ronda 3A B','Activo',$4)`,
  [values.venueA, values.venueB, codeA, codeB]);
  await owner.query('INSERT INTO public.deportes (id,nombre) VALUES ($1,$2)', [values.sport, `${id} deporte`]);
  await owner.query(`INSERT INTO public.personal
    (id,nombres,rol,activo,tipo_contrato,fecha_inicio,permite_varias_sedes)
    VALUES ($1,'QA Entrenador Ronda 3A','ENT',1,'Por horas',$2,true)`, [values.coach, date]);
  await owner.query(`INSERT INTO public.personal_sedes (id,personal_id,sede_id,horas_semanales)
    VALUES ($1,$2,$3,4),($4,$2,$5,4)`,
  [`${id}-coach-a`, values.coach, values.venueA, `${id}-coach-b`, values.venueB]);

  // El mismo entrenador no se puede solapar por categoría, disciplina ni sede.
  await owner.query(`INSERT INTO public.horarios
    (id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado)
    VALUES ($1,$2,'DEP-LOCAL',$3,'12:00','13:00',$5,'Activo'),
           ($6,$2,$7,$4,'12:00','13:00',$5,'Activo'),
           ($8,$9,$7,$10,'12:00','13:00',$5,'Activo')`,
  [`${id}-trainer-a`, values.venueA, year - 8, year - 7, day,
    `${id}-trainer-discipline`, values.sport, `${id}-trainer-venue`, values.venueB, year - 6]);
  await owner.query('INSERT INTO public.horario_profesores (id,horario_id,personal_id) VALUES ($1,$2,$3)',
    [`${id}-trainer-link`, `${id}-trainer-a`, values.coach]);
  for (const [suffix, scheduleId] of [['discipline', `${id}-trainer-discipline`], ['venue', `${id}-trainer-venue`]]) {
    await owner.query('BEGIN');
    await owner.query('SAVEPOINT trainer_overlap');
    const error = await capture(owner.query(
      'INSERT INTO public.horario_profesores (id,horario_id,personal_id) VALUES ($1,$2,$3)',
      [`${id}-trainer-link-${suffix}`, scheduleId, values.coach],
    ));
    await owner.query('ROLLBACK TO SAVEPOINT trainer_overlap');
    await owner.query('RELEASE SAVEPOINT trainer_overlap');
    await owner.query('COMMIT');
    ensure(error?.code === '23514' && /se cruza/.test(error.message),
      `El solape de entrenador entre ${suffix === 'venue' ? 'sedes' : 'disciplinas'} no se rechazó.`);
  }
  console.log('Entrenadores: cruce conservado entre categorías, disciplinas distintas y sedes distintas; no se añadieron reglas de alquiler/capacidad.');

  // (a) Matrícula toma FOR SHARE antes de que la edición intente cambiar categoría.
  await schedule('scheduleMat', values.venueA, year - 9);
  const matWriter = await beginNamed(`${id}-mat-writer`);
  const matEditor = await beginNamed(`${id}-mat-editor`);
  await insertStudent(matWriter, student(values.pupilMat, values.scheduleMat, year - 9, values.venueA));
  const matEdit = capture(matEditor.query('UPDATE public.horarios SET categoria=$2 WHERE id=$1', [values.scheduleMat, year - 8]));
  await waitForLock(owner, `${id}-mat-editor`);
  await matWriter.query('COMMIT');
  const matError = await matEdit;
  await matEditor.query('ROLLBACK');
  await Promise.all([matWriter.end(), matEditor.end()]);
  ensure(matError?.code === '23514', 'Editar categoría concurrente con matrícula no se rechazó.');
  const matIntegrity = await owner.query(`SELECT h.categoria, extract(year FROM a.fecha_nacimiento)::int AS alumno
    FROM public.horarios h JOIN public.alumnos a ON a.horario_id=h.id WHERE a.id=$1`, [values.pupilMat]);
  ensure(matIntegrity.rowCount === 1 && matIntegrity.rows[0].categoria === matIntegrity.rows[0].alumno,
    'La carrera matrícula/horario dejó categorías inconsistentes.');
  console.log('Concurrencia matrícula vs cambio de horario: la edición esperó y se rechazó; referencia íntegra.');

  // (b) Asistencia conserva su referencia si la desactivación espera su escritura.
  await schedule('scheduleAtt', values.venueA, year - 10, 'DEP-LOCAL', '14:00', '15:00');
  await insertStudent(owner, student(values.pupilAtt, values.scheduleAtt, year - 10, values.venueA));
  const attWriter = await beginNamed(`${id}-att-writer`);
  const attEditor = await beginNamed(`${id}-att-editor`);
  await attWriter.query(`INSERT INTO public.asistencias (id,fecha,tipo,alumno_id,horario_id,asistio)
    VALUES ($1,$2,'A',$3,$4,true)`, [`${id}-attendance`, date, values.pupilAtt, values.scheduleAtt]);
  const attEdit = attEditor.query("UPDATE public.horarios SET estado='Inactivo' WHERE id=$1", [values.scheduleAtt]);
  await waitForLock(owner, `${id}-att-editor`);
  await attWriter.query('COMMIT');
  await attEdit;
  await attEditor.query('COMMIT');
  await Promise.all([attWriter.end(), attEditor.end()]);
  const attIntegrity = await owner.query(`SELECT a.horario_id,h.id,h.estado
    FROM public.asistencias a JOIN public.horarios h ON h.id=a.horario_id WHERE a.id=$1`, [`${id}-attendance`]);
  ensure(attIntegrity.rowCount === 1 && attIntegrity.rows[0].horario_id === values.scheduleAtt && attIntegrity.rows[0].estado === 'Inactivo',
    'La concurrencia asistencia/desactivación dejó una referencia inconsistente.');
  console.log('Concurrencia asistencia vs desactivación: la escritura se serializó y la asistencia sigue vinculada.');

  // (c) La asignación gana el bloqueo FK; el borrado ve la referencia y revierte entero.
  await schedule('scheduleDelete', values.venueA, year - 11, 'DEP-LOCAL', '16:00', '17:00');
  const assigner = await beginNamed(`${id}-coach-writer`);
  const deleter = await beginNamed(`${id}-coach-deleter`);
  await assigner.query('INSERT INTO public.horario_profesores (id,horario_id,personal_id) VALUES ($1,$2,$3)',
    [`${id}-delete-link`, values.scheduleDelete, values.coach]);
  const deletion = capture(deleter.query('DELETE FROM public.horarios WHERE id=$1', [values.scheduleDelete]));
  await waitForLock(owner, `${id}-coach-deleter`);
  await assigner.query('COMMIT');
  const deleteError = await deletion;
  await deleter.query('ROLLBACK');
  await Promise.all([assigner.end(), deleter.end()]);
  ensure(deleteError?.code === '23503', 'El borrado concurrente no protegió la asignación del entrenador.');
  const assignmentIntegrity = await owner.query(`SELECT hp.horario_id,h.id
    FROM public.horario_profesores hp LEFT JOIN public.horarios h ON h.id=hp.horario_id WHERE hp.id=$1`, [`${id}-delete-link`]);
  ensure(assignmentIntegrity.rowCount === 1 && assignmentIntegrity.rows[0].id === values.scheduleDelete,
    'El borrado parcial eliminó el horario y dejó una asignación huérfana.');
  console.log('Concurrencia asignar entrenador vs eliminar horario: borrado rechazado sin escrituras parciales.');

  // (d) La creación bloquea FOR SHARE en sede; si la desactivación gana, no hay horario nuevo.
  const venueWriter = await beginNamed(`${id}-venue-writer`);
  const scheduleWriter = await beginNamed(`${id}-venue-schedule`);
  await venueWriter.query("UPDATE public.sedes SET estado='Inactivo' WHERE id=$1", [values.venueB]);
  const createAtInactiveVenue = capture(scheduleWriter.query(`INSERT INTO public.horarios
    (id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado)
    VALUES ($1,$2,'DEP-LOCAL',$3,'18:00','19:00',$4,'Activo')`,
  [values.scheduleVenueRace, values.venueB, year - 12, day]));
  await waitForLock(owner, `${id}-venue-schedule`);
  await venueWriter.query('COMMIT');
  const venueError = await createAtInactiveVenue;
  await scheduleWriter.query('ROLLBACK');
  await Promise.all([venueWriter.end(), scheduleWriter.end()]);
  ensure(venueError?.code === '23514' && /sede inactiva/.test(venueError.message),
    'Se creó un horario después de desactivarse la sede concurrentemente.');
  const venueRows = await owner.query('SELECT count(*)::int AS n FROM public.horarios WHERE id=$1', [values.scheduleVenueRace]);
  ensure(venueRows.rows[0].n === 0, 'La carrera de sede dejó un horario parcial.');
  console.log('Concurrencia desactivar sede vs crear horario: sede desactivada primero, alta rechazada y cero filas parciales.');
} finally {
  await owner.query('DELETE FROM public.asistencias WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.alumnos WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.horario_profesores WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.horarios WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.personal_sedes WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.personal WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.deportes WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  await owner.query('DELETE FROM public.sedes WHERE id LIKE $1', [`${id}%`]).catch(() => {});
  const residue = await owner.query(`SELECT
    (SELECT count(*) FROM public.horarios WHERE id LIKE $1) +
    (SELECT count(*) FROM public.alumnos WHERE id LIKE $1) +
    (SELECT count(*) FROM public.asistencias WHERE id LIKE $1) +
    (SELECT count(*) FROM public.horario_profesores WHERE id LIKE $1) +
    (SELECT count(*) FROM public.personal_sedes WHERE id LIKE $1) +
    (SELECT count(*) FROM public.personal WHERE id LIKE $1) +
    (SELECT count(*) FROM public.deportes WHERE id LIKE $1) +
    (SELECT count(*) FROM public.sedes WHERE id LIKE $1) AS n`, [`${id}%`]).catch(() => ({ rows: [{ n: 1 }] }));
  await owner.end();
  ensure(Number(residue.rows[0].n) === 0, 'La prueba dejó referencias temporales en PostgreSQL.');
}
