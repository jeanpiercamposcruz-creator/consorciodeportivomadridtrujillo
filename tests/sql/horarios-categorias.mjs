import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para la regresión local aislada.');

const id = 'QA-HC-' + randomUUID();
const anioLima = Number(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima', year: 'numeric',
}).format(new Date()));
const category = anioLima - 10;
const fechaLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const diaLima = String(new Date(`${fechaLima}T12:00:00-05:00`).getUTCDay() || 7);
const shared = { sede: 'SED-LOCAL-A', deporte: 'DEP-LOCAL', category, day: '2' };
const client = new Client({ connectionString: url });
await client.connect();

const insert = (suffix, start, end, extra = {}, conn = client) => conn.query(
  `INSERT INTO public.horarios
    (id, sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado)
   VALUES ($1,$2,$3,$4,$5,$6,$7,'Activo')`,
  [id + suffix, extra.sede ?? shared.sede, extra.deporte ?? shared.deporte,
    extra.category ?? shared.category, start, end, extra.day ?? shared.day],
);

try {
  // Reproduce el defecto previo dentro de una transacción: sin el trigger
  // nuevo, dos altas superpuestas para la misma categoría eran aceptadas.
  await client.query('BEGIN');
  await client.query('DROP TRIGGER trg_validar_integridad_horario ON public.horarios');
  await insert('-old-a', '10:00', '11:00');
  await insert('-old-b', '10:30', '11:30');
  const previo = await client.query('SELECT count(*)::int AS n FROM public.horarios WHERE id = ANY($1::text[])', [[id + '-old-a', id + '-old-b']]);
  if (previo.rows[0].n !== 2) throw new Error('No se reprodujo el duplicado de horario antes de la corrección.');
  await client.query('ROLLBACK');
  console.log('Horarios: reproducción pre-fix confirmó dos horarios superpuestos en la misma categoría.');
  await client.query('BEGIN');

  const concurrentes = [new Client({ connectionString: url }), new Client({ connectionString: url })];
  await Promise.all(concurrentes.map((conn) => conn.connect()));
  const inserts = await Promise.allSettled([
    insert('-race-a', '10:00', '11:00', {}, concurrentes[0]),
    insert('-race-b', '10:30', '11:30', {}, concurrentes[1]),
  ]);
  await Promise.all(concurrentes.map((conn) => conn.end()));
  if (inserts.filter((x) => x.status === 'fulfilled').length !== 1 ||
      inserts.filter((x) => x.status === 'rejected').length !== 1) {
    throw new Error('La concurrencia debe admitir exactamente un horario del grupo.');
  }
  const rechazo = inserts.find((x) => x.status === 'rejected');
  if (rechazo.reason.code !== '23514' || !String(rechazo.reason.message).includes('superpone')) {
    throw new Error('La segunda alta concurrente no recibió el rechazo de superposición esperado.');
  }
  const ganadorId = (await client.query(
    'SELECT id FROM public.horarios WHERE id = ANY($1::text[])', [[id + '-race-a', id + '-race-b']],
  )).rows[0].id;
  const inicioAdyacente = ganadorId === id + '-race-a' ? '11:00' : '11:30';
  const finAdyacente = ganadorId === id + '-race-a' ? '12:00' : '12:30';
  await insert('-adjacent', inicioAdyacente, finAdyacente);

  const assertRejected = async (suffix, start, end, extra, code, fragment) => {
    await client.query('SAVEPOINT invalid_schedule');
    let error;
    try { await insert(suffix, start, end, extra); } catch (caught) { error = caught; }
    await client.query('ROLLBACK TO SAVEPOINT invalid_schedule');
    await client.query('RELEASE SAVEPOINT invalid_schedule');
    if (!error || error.code !== code || !String(error.message).includes(fragment)) {
      throw new Error(`Horario inválido ${suffix}: se esperaba ${code} y mensaje ${fragment}; recibido ${error?.code} ${error?.message}`);
    }
  };
  await assertRejected('-bad-day', '13:00', '14:00', { day: '8' }, '23514', 'día');
  await assertRejected('-bad-time', '18:00', '18:00', {}, '23514', 'posterior');
  await assertRejected('-bad-category', '13:00', '14:00', { category: anioLima - 20 }, '23514', 'categoría');
  await insert('-min-age', '13:00', '14:00', { category: anioLima - 17, day: '5' });
  await insert('-max-age', '13:00', '14:00', { category: anioLima - 5, day: '6' });
  await assertRejected('-below-age', '13:00', '14:00', { category: anioLima - 18, day: '5' }, '23514', 'categoría');
  await assertRejected('-above-age', '13:00', '14:00', { category: anioLima - 4, day: '6' }, '23514', 'categoría');
  console.log('Horarios: los límites inclusivos de 5 y 17 años se aceptaron; las categorías de 4 y 18 años se rechazaron.');

  // Simula una fila histórica de categoría anterior al rango vigente y una
  // matrícula incompleta con fecha_nacimiento NULL, solo dentro de esta tx.
  await client.query('SAVEPOINT legacy_category_fixture');
  await client.query('DROP TRIGGER trg_validar_integridad_horario ON public.horarios');
  await insert('-legacy-null-birth', '20:00', '21:00', { category: anioLima - 18, day: '7' });
  await client.query(`CREATE TRIGGER trg_validar_integridad_horario
    BEFORE INSERT OR UPDATE OF sede_id, deporte_id, categoria, hora_inicio, hora_fin, dia_semana, estado
    ON public.horarios FOR EACH ROW EXECUTE FUNCTION public.fn_validar_integridad_horario()`);
  await client.query('ALTER TABLE public.alumnos DISABLE TRIGGER USER');
  try {
    const dni = String(10000000 + Number.parseInt(id.slice(7, 14), 16) % 90000000);
    await client.query(
      `INSERT INTO public.alumnos
        (id,nombres,apellidos,dni,fecha_nacimiento,deporte_id,sede_id,horario_id,condicion,modalidad,estado,
         costo_matricula,costo_mensualidad,meses,monto_pagado,fecha_registro)
       VALUES ($1,'Alumno','Legado nulo',$2,NULL,$3,$4,$5,'Ninguna','Formativo','Activo',0,0,0,0,$6)`,
      [id + '-legacy-null-student', dni, shared.deporte, shared.sede, id + '-legacy-null-birth', fechaLima],
    );
  } finally {
    await client.query('ALTER TABLE public.alumnos ENABLE TRIGGER USER');
  }
  await client.query('RELEASE SAVEPOINT legacy_category_fixture');
  const categoryBefore = await client.query('SELECT categoria FROM public.horarios WHERE id=$1', [id + '-legacy-null-birth']);
  await client.query('UPDATE public.horarios SET categoria=categoria WHERE id=$1', [id + '-legacy-null-birth']);
  await client.query('SAVEPOINT legacy_category_edit');
  let legacyEditError;
  try {
    await client.query('UPDATE public.horarios SET categoria=$2 WHERE id=$1', [id + '-legacy-null-birth', anioLima - 17]);
  } catch (error) {
    legacyEditError = error;
    await client.query('ROLLBACK TO SAVEPOINT legacy_category_edit');
  }
  await client.query('RELEASE SAVEPOINT legacy_category_edit');
  const legacyAfter = await client.query(
    `SELECT h.categoria, a.fecha_nacimiento FROM public.horarios h
       JOIN public.alumnos a ON a.horario_id=h.id WHERE h.id=$1`, [id + '-legacy-null-birth'],
  );
  if (categoryBefore.rows[0]?.categoria !== anioLima - 18 || legacyEditError?.code !== '23514' ||
      !String(legacyEditError.message).includes('matrículas') || legacyAfter.rows[0]?.categoria !== anioLima - 18 ||
      legacyAfter.rows[0]?.fecha_nacimiento !== null) {
    throw new Error('La edición del horario reescribió categoría histórica o dato NULL de la matrícula.');
  }
  console.log('Horarios: categoría histórica fuera de rango y fecha_nacimiento NULL permanecen intactas; el cambio de categoría se bloqueó.');
  await assertRejected('-bad-discipline', '13:00', '14:00', { deporte: id + '-missing' }, '23503', 'deporte');
  await assertRejected('-bad-venue', '13:00', '14:00', { sede: id + '-missing' }, '23503', 'sede');
  await client.query('SAVEPOINT inactive_venue');
  await client.query("UPDATE public.sedes SET estado = 'Inactivo' WHERE id = $1", [shared.sede]);
  let venueError;
  try { await insert('-inactive-venue', '13:00', '14:00'); } catch (caught) { venueError = caught; }
  await client.query('ROLLBACK TO SAVEPOINT inactive_venue');
  await client.query('RELEASE SAVEPOINT inactive_venue');
  if (venueError?.code !== '23514' || !String(venueError.message).includes('sede inactiva')) {
    throw new Error('No se rechazó un horario nuevo en una sede inactiva.');
  }
  console.log('Horarios: reglas de día, horas, categoría y disciplina rechazaron escrituras REST/SQL inválidas.');

  const personalId = id + '-trainer';
  await client.query(
    `INSERT INTO public.personal (id,nombres,rol,activo,fecha_inicio,tipo_contrato,permite_varias_sedes)
     VALUES ($1,'Entrenador temporal','ENT',1,$2,'Por horas',false)`, [personalId, fechaLima],
  );
  await client.query(
    `INSERT INTO public.personal_sedes (id,personal_id,sede_id,horas_semanales)
     VALUES ($1,$2,$3,2)`, [id + '-staff-seat', personalId, shared.sede],
  );
  await insert('-trainer-slot-a', '13:00', '14:00', { category: anioLima - 9 });
  await insert('-trainer-slot-b', '13:00', '14:00', { category: anioLima - 8 });
  await client.query(
    `INSERT INTO public.horario_profesores (id,horario_id,personal_id) VALUES ($1,$2,$3)`,
    [id + '-trainer-link-a', id + '-trainer-slot-a', personalId],
  );
  await client.query('SAVEPOINT trainer_overlap');
  let overlapError;
  try {
    await client.query(
      `INSERT INTO public.horario_profesores (id,horario_id,personal_id) VALUES ($1,$2,$3)`,
      [id + '-trainer-link-b', id + '-trainer-slot-b', personalId],
    );
  } catch (caught) { overlapError = caught; }
  await client.query('ROLLBACK TO SAVEPOINT trainer_overlap');
  await client.query('RELEASE SAVEPOINT trainer_overlap');
  if (overlapError?.code !== '23514' || !String(overlapError.message).includes('se cruza')) {
    throw new Error('Un entrenador quedó asignado a dos horarios activos superpuestos.');
  }
  await client.query('SAVEPOINT proteger_asignacion_personal');
  let asignacionError;
  try { await client.query('DELETE FROM public.horarios WHERE id=$1', [id + '-trainer-slot-a']); }
  catch (error) { asignacionError = error; }
  await client.query('ROLLBACK TO SAVEPOINT proteger_asignacion_personal');
  await client.query('RELEASE SAVEPOINT proteger_asignacion_personal');
  if (asignacionError?.code !== '23503' || !String(asignacionError.message).includes('personal')) {
    throw new Error('Borrar el horario eliminó una asignación de personal vinculada.');
  }
  console.log('Horarios: el trigger de asignación bloqueó cruces del entrenador con contrato vigente.');

  const rows = await client.query('SELECT id, estado FROM public.horarios WHERE id = ANY($1::text[])', [[id + '-race-a', id + '-race-b', id + '-adjacent']]);
  if (rows.rows.length !== 2) throw new Error('La concurrencia y el horario adyacente no dejaron exactamente dos filas.');
  const winner = rows.rows.find((row) => row.id !== id + '-adjacent');
  await client.query('UPDATE public.horarios SET estado = \'Inactivo\' WHERE id = $1', [winner.id]);
  await insert('-reactivate-slot', '10:00', '11:00');
  console.log('Horarios: desactivación libera el bloque; intervalos adyacentes son válidos.');

  // Reproducción pre-fix de integridad referencial: el trigger de calendario
  // validaba el nuevo valor, pero no los alumnos/asistencias ya vinculados.
  await insert('-linked', '23:50', '23:59', { category, day: diaLima });
  await client.query(
    `INSERT INTO public.alumnos
      (id,nombres,apellidos,fecha_nacimiento,deporte_id,sede_id,horario_id,condicion,modalidad,estado,
       costo_matricula,costo_mensualidad,meses,monto_pagado,fecha_registro)
     VALUES ($1,'Alumno','Histórico',$2,$3,$4,$5,'Ninguna','Formativo','Activo',0,0,0,0,$6)`,
    [id + '-alumno', `${anioLima - 10}-06-15`, shared.deporte, shared.sede, id + '-linked', fechaLima],
  );
  await client.query(
    `INSERT INTO public.asistencias (id,fecha,tipo,alumno_id,horario_id,asistio)
     VALUES ($1,$2,'A',$3,$4,true)`,
    [id + '-attendance', fechaLima, id + '-alumno', id + '-linked'],
  );
  await client.query('SAVEPOINT reproduccion_referencias');
  await client.query('DROP TRIGGER trg_00_proteger_horario_referenciado ON public.horarios');
  await client.query('UPDATE public.horarios SET categoria = $2 WHERE id = $1', [id + '-linked', category + 1]);
  const inconsistencia = await client.query(
    `SELECT h.categoria AS categoria_horario, extract(year FROM a.fecha_nacimiento)::int AS categoria_alumno
       FROM public.horarios h JOIN public.alumnos a ON a.horario_id=h.id WHERE h.id=$1`, [id + '-linked'],
  );
  if (inconsistencia.rows[0]?.categoria_horario === inconsistencia.rows[0]?.categoria_alumno) {
    throw new Error('No se reprodujo la desincronización pre-fix de categoría con matrícula.');
  }
  await client.query('ROLLBACK TO SAVEPOINT reproduccion_referencias');
  await client.query('RELEASE SAVEPOINT reproduccion_referencias');
  console.log('Horarios: reproducción pre-fix cambió categoría pese a matrícula y asistencia históricas.');

  await client.query('SAVEPOINT proteger_categoria_vinculada');
  let categoriaError;
  try { await client.query('UPDATE public.horarios SET categoria=$2 WHERE id=$1', [id + '-linked', category + 1]); }
  catch (error) { categoriaError = error; }
  await client.query('ROLLBACK TO SAVEPOINT proteger_categoria_vinculada');
  await client.query('RELEASE SAVEPOINT proteger_categoria_vinculada');
  if (categoriaError?.code !== '23514' || !String(categoriaError.message).includes('matrículas')) {
    throw new Error('La categoría vinculada a matrícula no se protegió con SQLSTATE 23514.');
  }

  await client.query('SAVEPOINT proteger_asistencia_historica');
  let horarioHistoricoError;
  try { await client.query("UPDATE public.horarios SET hora_inicio='23:51' WHERE id=$1", [id + '-linked']); }
  catch (error) { horarioHistoricoError = error; }
  await client.query('ROLLBACK TO SAVEPOINT proteger_asistencia_historica');
  await client.query('RELEASE SAVEPOINT proteger_asistencia_historica');
  if (horarioHistoricoError?.code !== '23514' || !String(horarioHistoricoError.message).includes('asistencias históricas')) {
    throw new Error('Se permitió reescribir la identidad de un horario con asistencia histórica.');
  }

  await client.query('SAVEPOINT proteger_borrado_horario');
  let borradoError;
  try { await client.query('DELETE FROM public.horarios WHERE id=$1', [id + '-linked']); }
  catch (error) { borradoError = error; }
  await client.query('ROLLBACK TO SAVEPOINT proteger_borrado_horario');
  await client.query('RELEASE SAVEPOINT proteger_borrado_horario');
  if (borradoError?.code !== '23503' || !String(borradoError.message).includes('horario vinculado')) {
    throw new Error('Se permitió borrar un horario vinculado a registros académicos.');
  }

  await client.query("UPDATE public.horarios SET estado='Inactivo' WHERE id=$1", [id + '-linked']);
  const historico = await client.query(
    `SELECT a.id, a.alumno_id, a.horario_id, h.categoria
       FROM public.asistencias a JOIN public.horarios h ON h.id=a.horario_id WHERE a.id=$1`, [id + '-attendance'],
  );
  if (historico.rowCount !== 1 || historico.rows[0].horario_id !== id + '-linked' || historico.rows[0].categoria !== category) {
    throw new Error('La desactivación no conservó la matrícula y asistencia históricas vinculadas.');
  }
  await client.query("UPDATE public.horarios SET estado='Activo' WHERE id=$1", [id + '-linked']);
  console.log('Horarios: categoría, sede/disciplina y calendario referenciados protegidos; desactivar conserva asistencia e inscripción.');
} finally {
  await client.query('ROLLBACK').catch(() => {});
  await client.query('DELETE FROM public.horarios WHERE id LIKE $1', [id + '%']).catch(() => {});
  await client.query('DELETE FROM public.personal_sedes WHERE id LIKE $1', [id + '%']).catch(() => {});
  await client.query('DELETE FROM public.personal WHERE id LIKE $1', [id + '%']).catch(() => {});
  const residuos = await client.query('SELECT count(*)::int AS n FROM public.horarios WHERE id LIKE $1', [id + '%']).catch(() => ({ rows: [{ n: -1 }] }));
  const residuosEntrenador = await client.query('SELECT count(*)::int AS n FROM public.personal WHERE id LIKE $1', [id + '%']).catch(() => ({ rows: [{ n: -1 }] }));
  const residuosSedes = await client.query('SELECT count(*)::int AS n FROM public.personal_sedes WHERE id LIKE $1', [id + '%']).catch(() => ({ rows: [{ n: -1 }] }));
  if (residuos.rows[0].n !== 0 || residuosEntrenador.rows[0].n !== 0 || residuosSedes.rows[0].n !== 0) {
    throw new Error('La regresión de horarios dejó fixtures de horario o entrenador en PostgreSQL.');
  }
  await client.end();
}
