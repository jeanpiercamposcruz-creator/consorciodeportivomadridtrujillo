import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para las pruebas de Personal y Planillas.');

const db = new Client({ connectionString: url });
const key = `QA-PP-${randomUUID()}`;
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const ayer = new Date(`${hoy}T12:00:00-05:00`);
ayer.setUTCDate(ayer.getUTCDate() - 1);
const fechaAyer = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(ayer);
const fechaFutura = new Date(`${hoy}T12:00:00-05:00`);
fechaFutura.setUTCDate(fechaFutura.getUTCDate() + 14);
const inicioFuturo = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fechaFutura);
fechaFutura.setUTCDate(fechaFutura.getUTCDate() + 30);
const finFuturo = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fechaFutura);
const exigir = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };

async function debeRechazar(sql, args, descripcion) {
  await db.query('SAVEPOINT caso_personal');
  let error;
  try { await db.query(sql, args); } catch (e) { error = e; }
  await db.query('ROLLBACK TO SAVEPOINT caso_personal');
  await db.query('RELEASE SAVEPOINT caso_personal');
  exigir(error?.code === '23514', `${descripcion}: se esperaba SQLSTATE 23514 y se obtuvo ${error?.code || 'éxito'}`);
}

const alta = `INSERT INTO public.personal
  (id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,fecha_fin,precio_hora,sueldo_fijo,jornada)
  VALUES ($1,$2,$3,'ENT',$4,$5,$6,$7,$8,$9,'Por horas')`;

await db.connect();
try {
  await db.query('BEGIN');
  await db.query(alta, [`${key}-vigente`, 'QA Entrenador Vigente', '91000001', 1, 'Por horas', hoy, hoy, 25.50, 1200]);
  await db.query(alta, [`${key}-historico`, 'QA Entrenador Histórico', '91000002', 0, 'Planilla', '2020-01-01', fechaAyer, 18, 0]);
  await db.query(alta, [`${key}-futuro`, 'QA Entrenador Futuro', '91000010', 0, 'Locación de servicios', inicioFuturo, finFuturo, 32.75, 0]);
  // Fixture legacy sintético: solo el entorno efímero permite sembrar valores
  // incompletos que las escrituras normales rechazan.
  await db.query('ALTER TABLE public.personal DISABLE TRIGGER trg_validar_contrato_personal_en_cambios');
  await db.query(`INSERT INTO public.personal(id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,fecha_fin,precio_hora,sueldo_fijo,jornada)
    VALUES ($1,'QA Personal Legacy Nulo','91000011','ENT',0,NULL,NULL,NULL,NULL,NULL,NULL)`, [`${key}-nulo`]);
  await db.query('ALTER TABLE public.personal ENABLE TRIGGER trg_validar_contrato_personal_en_cambios');
  await db.query(`UPDATE public.personal SET nombres='QA Personal Legacy Editado',version=version+1 WHERE id=$1`, [`${key}-nulo`]);

  await debeRechazar(alta, [`${key}-fin`, 'QA Fin Inválido', '91000003', 1, 'Por horas', hoy, fechaAyer, 20, 0], 'Fecha de fin anterior al inicio');
  await debeRechazar(alta, [`${key}-tarifa`, 'QA Tarifa Negativa', '91000004', 1, 'Por horas', hoy, null, -1, 0], 'Tarifa negativa');
  await debeRechazar(alta, [`${key}-precision`, 'QA Tarifa Precisión', '91000005', 1, 'Por horas', hoy, null, 1.239, 0], 'Tarifa con más de dos decimales');
  await debeRechazar(alta, [`${key}-vencido`, 'QA Contrato Vencido', '91000006', 1, 'Por horas', '2020-01-01', fechaAyer, 20, 0], 'Contrato vencido activo');
  await debeRechazar(alta, [`${key}-tipo`, 'QA Tipo Inválido', '91000007', 0, 'Temporal', hoy, null, 20, 0], 'Tipo de contrato inválido');

  await db.query(alta.replace('(id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,fecha_fin,precio_hora,sueldo_fijo,jornada)', '(id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,fecha_fin,precio_hora,sueldo_fijo,jornada,permite_varias_sedes)').replace("VALUES ($1,$2,$3,'ENT',$4,$5,$6,$7,$8,$9,'Por horas')", "VALUES ($1,$2,$3,'ENT',$4,$5,$6,$7,$8,$9,'Por horas',$10)"),
    [`${key}-una-sede`, 'QA Entrenador Una Sede', '91000008', 1, 'Por horas', hoy, null, 20, 0, false]);
  await db.query('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,$3)', [`${key}-ps-a`, `${key}-una-sede`, 'SED-LOCAL-A']);
  await debeRechazar('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,$3)', [`${key}-ps-b-rechazo`, `${key}-una-sede`, 'SED-LOCAL-B'], 'Personal sin permiso multisede');

  await db.query(alta.replace('(id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,fecha_fin,precio_hora,sueldo_fijo,jornada)', '(id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,fecha_fin,precio_hora,sueldo_fijo,jornada,permite_varias_sedes)').replace("VALUES ($1,$2,$3,'ENT',$4,$5,$6,$7,$8,$9,'Por horas')", "VALUES ($1,$2,$3,'ENT',$4,$5,$6,$7,$8,$9,'Por horas',$10)"),
    [`${key}-multi-sede`, 'QA Entrenador Multisede', '91000009', 1, 'Por horas', hoy, null, 20, 0, true]);
  await db.query('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,$3),($4,$2,$5)', [`${key}-ps-multi-a`, `${key}-multi-sede`, 'SED-LOCAL-A', `${key}-ps-multi-b`, 'SED-LOCAL-B']);

  const filas = await db.query('SELECT id,activo,fecha_inicio::text AS fecha_inicio,fecha_fin::text AS fecha_fin,precio_hora,sueldo_fijo FROM public.personal WHERE id LIKE $1', [`${key}%`]);
  exigir(filas.rowCount === 6, 'Las condiciones contractuales válidas e históricas deben conservarse.');
  exigir(filas.rows.find((x) => x.id === `${key}-vigente`)?.fecha_fin === hoy, 'La fecha de fin igual a hoy debe seguir vigente en America/Lima.');
  exigir(filas.rows.find((x) => x.id === `${key}-historico`)?.activo === 0, 'El registro vencido debe permanecer inactivo.');
  exigir(filas.rows.find((x) => x.id === `${key}-futuro`)?.fecha_inicio === inicioFuturo, 'El contrato futuro debe conservar su fecha de inicio.');
  exigir(filas.rows.find((x) => x.id === `${key}-nulo`)?.fecha_inicio === null && filas.rows.find((x) => x.id === `${key}-nulo`)?.precio_hora === null,
    'Los campos contractuales nulos de un registro legacy inactivo deben conservarse.');
  await db.query('ROLLBACK');

  const residuos = await db.query('SELECT count(*)::int AS total FROM public.personal WHERE id LIKE $1', [`${key}%`]);
  exigir(residuos.rows[0].total === 0, 'La prueba dejó personal sintético residual.');
  console.log('Personal: fechas contractuales, tarifas, vigencia Lima y rollback sin residuos aprobados.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}
