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
  await assertRejected('-bad-discipline', '13:00', '14:00', { deporte: id + '-missing' }, '23503', 'deporte');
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
  console.log('Horarios: el trigger de asignación bloqueó cruces del entrenador con contrato vigente.');

  const rows = await client.query('SELECT id, estado FROM public.horarios WHERE id = ANY($1::text[])', [[id + '-race-a', id + '-race-b', id + '-adjacent']]);
  if (rows.rows.length !== 2) throw new Error('La concurrencia y el horario adyacente no dejaron exactamente dos filas.');
  const winner = rows.rows.find((row) => row.id !== id + '-adjacent');
  await client.query('UPDATE public.horarios SET estado = \'Inactivo\' WHERE id = $1', [winner.id]);
  await insert('-reactivate-slot', '10:00', '11:00');
  console.log('Horarios: desactivación libera el bloque; intervalos adyacentes son válidos.');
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
