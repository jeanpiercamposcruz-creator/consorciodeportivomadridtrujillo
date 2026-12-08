import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para la regresión concurrente de personal.');

const db = new Client({ connectionString: url });
const id = `QA-PP-RACE-${randomUUID()}`;
const exigir = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
const lote = (operacion, fila) => [{ name: 'personal', insert: [], update: operacion === 'update' ? [fila] : [], delete: [] }];

await db.connect();
try {
  await db.query('BEGIN');
  const adm = await db.query("SELECT user_id::text FROM public.perfiles WHERE rol = 'ADM' ORDER BY user_id LIMIT 1");
  exigir(adm.rowCount === 1, 'Se requiere una cuenta sintética ADM para simular las sesiones concurrentes.');
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [adm.rows[0].user_id]);
  await db.query(`INSERT INTO public.personal (id,nombres,rol,activo,precio_hora,tipo_contrato,fecha_inicio)
    VALUES ($1,'QA Personal concurrencia','ENT',1,20,'Por horas',CURRENT_DATE)`, [id]);

  // Reproducción previa: sin el guard de versión, el segundo snapshot completo
  // pisa silenciosamente la tarifa que confirmó la primera sesión.
  await db.query('SAVEPOINT reproducir_sin_guardia');
  await db.query('DROP TRIGGER trg_controlar_version_personal ON public.personal');
  await db.query('ALTER TABLE public.personal DROP COLUMN version');
  const previo = (await db.query('SELECT to_jsonb(p) AS fila FROM public.personal p WHERE id=$1', [id])).rows[0].fila;
  const primero = { ...previo, precio_hora: 40 };
  const segundo = { ...previo, nombres: 'Cambio de segunda sesión' };
  await db.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(lote('update', primero))]);
  await db.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(lote('update', segundo))]);
  const reproducido = (await db.query('SELECT nombres,precio_hora FROM public.personal WHERE id=$1', [id])).rows[0];
  exigir(reproducido.precio_hora === '20', 'La reproducción previa debe mostrar el sobrescrito silencioso de la tarifa.');
  exigir(reproducido.nombres === 'Cambio de segunda sesión', 'La reproducción previa debe guardar el segundo snapshot.');
  await db.query('ROLLBACK TO SAVEPOINT reproducir_sin_guardia');
  await db.query('RELEASE SAVEPOINT reproducir_sin_guardia');

  const base = (await db.query('SELECT to_jsonb(p) AS fila FROM public.personal p WHERE id=$1', [id])).rows[0].fila;
  const cambioA = { ...base, precio_hora: 40 };
  const cambioB = { ...base, nombres: 'Cambio concurrente rechazado' };
  await db.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(lote('update', cambioA))]);
  await db.query('SAVEPOINT guardar_snapshot_antiguo');
  let conflicto;
  try {
    await db.query('SELECT public.erp_persistir_lote($1::jsonb)', [JSON.stringify(lote('update', cambioB))]);
  } catch (error) { conflicto = error; }
  await db.query('ROLLBACK TO SAVEPOINT guardar_snapshot_antiguo');
  await db.query('RELEASE SAVEPOINT guardar_snapshot_antiguo');
  exigir(conflicto?.code === 'PT409', `El snapshot desactualizado debe recibir PT409, se recibió ${conflicto?.code || 'éxito'}.`);
  const final = (await db.query('SELECT nombres,precio_hora,version FROM public.personal WHERE id=$1', [id])).rows[0];
  exigir(final.nombres === 'QA Personal concurrencia' && final.precio_hora === '40' && final.version === '2',
    'El cambio confirmado debe permanecer y aumentar la versión exactamente una vez.');

  await db.query('SAVEPOINT duplicado_personal');
  let duplicado;
  try {
    await db.query(`INSERT INTO public.personal (id,nombres,rol,activo,precio_hora,tipo_contrato,fecha_inicio)
      VALUES ($1,'Duplicado','ENT',1,20,'Por horas',CURRENT_DATE)`, [id]);
  } catch (error) { duplicado = error; }
  await db.query('ROLLBACK TO SAVEPOINT duplicado_personal');
  await db.query('RELEASE SAVEPOINT duplicado_personal');
  exigir(duplicado?.code === '23505', 'Una repetición del mismo identificador debe rechazarse con 23505.');

  await db.query('DELETE FROM public.personal WHERE id=$1', [id]);
  await db.query('COMMIT');
  const residuos = await db.query('SELECT count(*)::int AS total FROM public.personal WHERE id=$1', [id]);
  exigir(residuos.rows[0].total === 0, 'La prueba concurrente dejó personal sintético residual.');
  console.log('Personal: reproducción del sobrescrito previo, conflicto PT409, duplicate key 23505 y limpieza aprobados.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}
