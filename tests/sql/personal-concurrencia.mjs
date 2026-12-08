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
  const cambioA = { ...base, precio_hora: 40, version: Number(base.version) + 1 };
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

  await db.query('SAVEPOINT omitir_version');
  let versionAusente;
  try { await db.query('UPDATE public.personal SET nombres=$2 WHERE id=$1', [id, 'Actualización sin token']); }
  catch (error) { versionAusente = error; }
  await db.query('ROLLBACK TO SAVEPOINT omitir_version');
  await db.query('RELEASE SAVEPOINT omitir_version');
  exigir(versionAusente?.code === 'PT409', `UPDATE SQL sin token debe recibir PT409, se recibió ${versionAusente?.code || 'éxito'}.`);

  await db.query('SAVEPOINT token_incorrecto');
  let versionIncorrecta;
  try { await db.query('UPDATE public.personal SET nombres=$2,version=99 WHERE id=$1', [id, 'Token incorrecto']); }
  catch (error) { versionIncorrecta = error; }
  await db.query('ROLLBACK TO SAVEPOINT token_incorrecto');
  await db.query('RELEASE SAVEPOINT token_incorrecto');
  exigir(versionIncorrecta?.code === 'PT409', 'UPDATE con token distinto a OLD.version + 1 debe recibir PT409.');

  // Revocar multisede con más de una asignación falla y conserva todo.
  await db.query(`UPDATE public.personal SET permite_varias_sedes=true,version=version+1 WHERE id=$1`, [id]);
  await db.query(`INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,'SED-LOCAL-A'),($3,$2,'SED-LOCAL-B')`, [id + '-A', id, id + '-B']);
  await db.query('SAVEPOINT revocar_multisede');
  let revocacion;
  try { await db.query('UPDATE public.personal SET permite_varias_sedes=false,version=version+1 WHERE id=$1', [id]); }
  catch (error) { revocacion = error; }
  if (!revocacion) {
    try { await db.query('SET CONSTRAINTS trg_personal_multisede_consistente IMMEDIATE'); }
    catch (error) { revocacion = error; }
  }
  await db.query('ROLLBACK TO SAVEPOINT revocar_multisede');
  await db.query('RELEASE SAVEPOINT revocar_multisede');
  exigir(revocacion?.code === '23514', 'No se debe revocar multisede con varias asignaciones.');
  exigir((await db.query('SELECT count(*)::int AS n FROM public.personal_sedes WHERE personal_id=$1', [id])).rows[0].n === 2,
    'El rechazo de revocación debe preservar las dos sedes.');
  await db.query('DELETE FROM public.personal_sedes WHERE personal_id=$1', [id]);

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

  const carreraId = id + '-SEDE-RACE';
  await db.query(`INSERT INTO public.personal(id,nombres,rol,activo,precio_hora,tipo_contrato,fecha_inicio,permite_varias_sedes)
    VALUES ($1,'QA permiso concurrente','ENT',1,20,'Por horas',CURRENT_DATE,true)`, [carreraId]);
  await db.query('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,\'SED-LOCAL-A\')', [carreraId + '-A', carreraId]);
  const asigna = new Client({ connectionString: url });
  const revoca = new Client({ connectionString: url });
  await Promise.all([asigna.connect(), revoca.connect()]);
  try {
    await asigna.query('BEGIN');
    await asigna.query('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,\'SED-LOCAL-B\')', [carreraId + '-B', carreraId]);
    await revoca.query('BEGIN');
    const intento = revoca.query('UPDATE public.personal SET permite_varias_sedes=false,version=version+1 WHERE id=$1', [carreraId]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await asigna.query('COMMIT');
    let carreraError;
    try { await intento; await revoca.query('COMMIT'); } catch (error) { carreraError = error; }
    await revoca.query('ROLLBACK').catch(() => {});
    exigir(carreraError?.code === '23514', `La revocación concurrente debe ver la nueva sede y recibir 23514, recibió ${carreraError?.code || 'éxito'}.`);
    const conservadas = await db.query('SELECT count(*)::int AS n FROM public.personal_sedes WHERE personal_id=$1', [carreraId]);
    exigir(conservadas.rows[0].n === 2, 'La carrera no debe perder asignaciones de sede.');
  } finally {
    await asigna.end();
    await revoca.end();
  }
  await db.query('DELETE FROM public.personal_sedes WHERE personal_id=$1', [carreraId]);
  await db.query('DELETE FROM public.personal WHERE id=$1', [carreraId]);
  const residuos = await db.query('SELECT count(*)::int AS total FROM public.personal WHERE id=$1', [id]);
  exigir(residuos.rows[0].total === 0, 'La prueba concurrente dejó personal sintético residual.');
  exigir((await db.query('SELECT count(*)::int AS total FROM public.personal WHERE id=$1', [carreraId])).rows[0].total === 0,
    'La prueba de revocación concurrente dejó personal sintético residual.');
  console.log('Personal: omisión/versiones PT409, concurrencia, duplicados, revocación multisede y limpieza aprobados.');
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await db.end();
}
