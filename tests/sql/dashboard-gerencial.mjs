import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para la regresión del Dashboard Gerencial.');

const db = new Client({ connectionString: url });
const fecha = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(new Date()).map(({ type, value }) => [type, value]));
const periodo = `${fecha.year}-${fecha.month}-01`;
const exigir = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };

async function rechazar(sql, userId, rol, estado) {
  await db.query('SAVEPOINT seguridad_dashboard');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [userId || '']);
  let error;
  try { await db.query(sql, [periodo]); } catch (e) { error = e; }
  await db.query('ROLLBACK TO SAVEPOINT seguridad_dashboard');
  await db.query('RELEASE SAVEPOINT seguridad_dashboard');
  exigir(error?.code === estado, `${rol} debía ser rechazado con SQLSTATE ${estado}; se obtuvo ${error?.code || 'éxito'}.`);
}

try {
  await db.connect();
  const usuarios = (await db.query("SELECT rol,user_id FROM public.perfiles WHERE rol IN ('ADM','REC','ENT') ORDER BY rol,user_id" )).rows;
  const adm = usuarios.find((x) => x.rol === 'ADM');
  const rec = usuarios.find((x) => x.rol === 'REC');
  const ent = usuarios.find((x) => x.rol === 'ENT');
  exigir(adm?.user_id && rec?.user_id && ent?.user_id, 'Se requieren cuentas sintéticas Auth ADM, REC y ENT.');
  const permisos = (await db.query(`SELECT has_function_privilege('authenticated','public.erp_dashboard_planillas(date)','EXECUTE') AS autenticado,
    NOT has_function_privilege('anon','public.erp_dashboard_planillas(date)','EXECUTE') AS anon_bloqueado`)).rows[0];
  exigir(permisos.autenticado && permisos.anon_bloqueado, 'Los permisos SQL del RPC deben permitir authenticated y denegar anon.');

  await db.query('BEGIN');
  await db.query('SET LOCAL ROLE authenticated');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [adm.user_id]);
  const filasAdm = (await db.query('SELECT count(*)::int AS n FROM public.personal')).rows[0].n;
  exigir(filasAdm > 0, 'RLS ADM debe permitir leer el directorio privado de personal.');
  const datos = (await db.query('SELECT public.erp_dashboard_planillas($1::date) AS datos', [periodo])).rows[0].datos;
  exigir(datos.periodo === periodo && Array.isArray(datos.devengo_sedes), 'ADM debe consultar el reporte mensual con reparto por sede.');
  const devengoSedes = datos.devengo_sedes.reduce((s, x) => s + Number(x.monto), 0);
  exigir(Math.round((devengoSedes - Number(datos.devengo)) * 100) === 0,
    `El devengo por sedes (${devengoSedes}) debe conciliar con el global ERP (${datos.devengo}).`);

  for (const [rol, user] of [['REC', rec], ['ENT', ent]]) {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user.user_id]);
    const filas = (await db.query('SELECT count(*)::int AS n FROM public.personal')).rows[0].n;
    exigir(filas === 0, `RLS debe ocultar salarios del directorio a ${rol}.`);
    await rechazar('SELECT public.erp_dashboard_planillas($1::date)', user.user_id, rol, '42501');
  }
  await rechazar('SELECT public.erp_dashboard_planillas($1::date)', null, 'anon', '42501');
  await db.query('ROLLBACK');
  console.log('OK dashboard-gerencial SQL: privilegios Auth, RLS ADM/REC/ENT, RPC con SQLSTATE 42501 y conciliación multisede/global; transacción revertida.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}
