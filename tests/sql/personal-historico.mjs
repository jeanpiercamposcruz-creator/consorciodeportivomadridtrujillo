import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para la regresión histórica de personal.');
const db = new Client({ connectionString: url });
const exigir = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };

await db.connect();
try {
  await db.query('BEGIN');
  const antes = await db.query(`SELECT p.precio_hora, a.id AS asistencia_id, a.fecha::text AS fecha
    FROM public.personal p JOIN public.asistencias a ON a.personal_id=p.id
    WHERE p.id='ZZ-PER-REPORTES' AND a.id='ZZ-ASI-REPORTES'`);
  exigir(antes.rowCount === 1, 'Debe existir la asistencia histórica sintética vinculada al entrenador.');
  await db.query("UPDATE public.personal SET precio_hora = 9, version = version + 1 WHERE id='ZZ-PER-REPORTES'");
  const despues = await db.query(`SELECT p.precio_hora, a.id AS asistencia_id, a.fecha::text AS fecha
    FROM public.personal p JOIN public.asistencias a ON a.personal_id=p.id
    WHERE p.id='ZZ-PER-REPORTES' AND a.id='ZZ-ASI-REPORTES'`);
  exigir(despues.rows[0].asistencia_id === antes.rows[0].asistencia_id && despues.rows[0].fecha === antes.rows[0].fecha,
    'Cambiar la tarifa no debe desvincular ni alterar la asistencia histórica.');
  exigir(Number(despues.rows[0].precio_hora) === 9, 'La fila de personal contiene únicamente la tarifa actualizada.');

  const snapshot = await db.query(`SELECT count(*)::int AS total FROM information_schema.columns
    WHERE table_schema='public' AND table_name='asistencias'
      AND column_name IN ('precio_hora_snapshot','tarifa_snapshot','monto_devengado')`);
  exigir(snapshot.rows[0].total === 0, 'La asistencia histórica no debe aparentar tener una tarifa snapshot que el esquema no guarda.');
  const emisiones = await db.query(`SELECT count(*)::int AS total FROM information_schema.tables
    WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name ~* '(planilla|liquidacion_personal|nomina)'`);
  exigir(emisiones.rows[0].total === 0, 'La auditoría debe confirmar que no hay una tabla de planillas emitidas.');
  await db.query('ROLLBACK');
  console.log('Historial de personal: tarifa actual modificable, asistencia conservada y ausencia de tarifa snapshot/emisión confirmadas.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}
