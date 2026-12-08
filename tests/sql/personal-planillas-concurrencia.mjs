import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para la prueba concurrente de planillas.');
const exigir = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const inicio = hoy.slice(0, 7) + '-01';
const clave = `QA-CONC-${randomUUID()}`;
const personId = `${clave}-P`;
const [a, b] = [new Client({ connectionString: url }), new Client({ connectionString: url })];
const ids = [];
const invoke = async (db, sql, args) => (await db.query(sql, args)).rows[0];
const intento = (db, sql, args) => db.query(sql, args).then((r) => ({ ok: true, value: r.rows[0] }), (e) => ({ ok: false, code: e.code }));

await Promise.all([a.connect(), b.connect()]);
try {
  const { rows: [adm1] } = await a.query("SELECT user_id FROM public.perfiles WHERE rol='ADM' ORDER BY user_id LIMIT 1");
  const { rows: [adm2] } = await a.query("SELECT user_id FROM public.perfiles WHERE rol='ADM' ORDER BY user_id OFFSET 1 LIMIT 1");
  exigir(adm1?.user_id && adm2?.user_id && adm1.user_id !== adm2.user_id, 'Se requieren dos identidades ADM distintas.');
  await Promise.all([
    a.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [adm1.user_id]),
    b.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [adm2.user_id]),
  ]);
  await a.query('ALTER TABLE public.personal DISABLE TRIGGER trg_validar_contrato_personal_en_cambios');
  await a.query(`INSERT INTO public.personal(id,nombres,dni,rol,activo,tipo_contrato,fecha_inicio,precio_hora,sueldo_fijo,jornada)
    VALUES($1,'QA concurrencia planillas',$2,'ENT',1,'Planilla',$3,1,100,'Por horas')`, [personId, String(90000000 + Math.floor(Math.random() * 999999)), hoy]);
  await a.query('ALTER TABLE public.personal ENABLE TRIGGER trg_validar_contrato_personal_en_cambios');
  await a.query('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES($1,$2,$3)', [`${clave}-S`, personId, 'SED-LOCAL-A']);
  await invoke(a, `SELECT public.erp_registrar_vigencia_tarifaria_personal($1,'SUELDO_FIJO',$2,'PEN',NULL,100,'MES',NULL,NULL) AS id`, [personId, hoy]);

  const months = [1, 2, 3, 4].map((offset) => {
    const d = new Date(`${inicio}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + offset); return d.toISOString().slice(0, 10);
  });
  const create = async (period) => {
    const row = await invoke(a, 'SELECT public.erp_crear_borrador_planilla($1,$2::date,$3::jsonb) AS id',
      [personId, period, JSON.stringify({ prorratear_dias_calendario: false, asignaciones: [{ sede_id: 'SED-LOCAL-A', porcentaje: 100 }] })]);
    ids.push(row.id);
    return row.id;
  };
  const planillas = await Promise.all(months.map(create));
  const emitResults = await Promise.all([a, b].map((db) => intento(db, 'SELECT public.erp_emitir_planilla($1) AS resultado', [planillas[0]])));
  exigir(emitResults.filter((x) => x.ok).length === 1 && emitResults.filter((x) => !x.ok && x.code === 'PT409').length === 1,
    'Dos ADM concurrentes deben producir una sola emisión y un conflicto para la otra llamada.');
  for (const id of planillas.slice(1)) await invoke(a, 'SELECT public.erp_emitir_planilla($1) AS resultado', [id]);
  const fecha = hoy;

  const mismaOperacion = randomUUID();
  const pagosIdempotentes = await Promise.all([a, b].map((db) => intento(db,
    'SELECT public.erp_pagar_planilla($1,$2,40,$3,\'SED-LOCAL-A\',$4) AS resultado',
    [planillas[1], mismaOperacion, fecha, `DUP-${mismaOperacion}`])));
  exigir(pagosIdempotentes.every((x) => x.ok) && pagosIdempotentes.filter((x) => x.value.resultado.repetido).length === 1,
    'Dos ADM con la misma clave y solicitud deben resolver como una operación idempotente.');

  const ref = `REF-${randomUUID()}`;
  const pagoConRef = await Promise.all([a, b].map((db) => intento(db,
    'SELECT public.erp_pagar_planilla($1,$2,20,$3,\'SED-LOCAL-A\',$4) AS resultado',
    [planillas[2], randomUUID(), fecha, ref])));
  exigir(pagoConRef.filter((x) => x.ok).length === 1 && pagoConRef.filter((x) => !x.ok && x.code === 'PT409').length === 1,
    'Dos UUID distintos no pueden registrar concurrentemente el mismo desembolso.');

  const referenciaCruzada = `MIXED-${randomUUID()}`;
  const pagoCruzado = randomUUID();
  const transaccional = intento(a, 'SELECT public.erp_pagar_planilla($1,$2,10,$3,\'SED-LOCAL-A\',$4) AS resultado',
    [planillas[0], pagoCruzado, fecha, referenciaCruzada]);
  const manual = intento(b, `INSERT INTO public.caja_movimientos(id,fecha,sede_id,tipo,concepto,detalle,monto,origen)
    VALUES($1,$2,'SED-LOCAL-A','E','Planilla de entrenadores',$3,10,'manual')`,
    [randomUUID(), fecha, referenciaCruzada]);
  const disputa = await Promise.all([transaccional, manual]);
  exigir(disputa.filter((x) => x.ok).length === 1 && disputa.filter((x) => !x.ok && x.code === 'PT409').length === 1,
    'Una carrera manual/transaccional con la misma referencia debe aceptar exactamente una ruta.');
  if (disputa[0].ok) ids.push(planillas[0]);

  const sobrepagos = await Promise.all([a, b].map((db) => intento(db,
    'SELECT public.erp_pagar_planilla($1,$2,60,$3,\'SED-LOCAL-A\',$4) AS resultado',
    [planillas[3], randomUUID(), fecha, `OVER-${randomUUID()}`])));
  exigir(sobrepagos.filter((x) => x.ok).length === 1 && sobrepagos.filter((x) => !x.ok && x.code === 'PT409').length === 1,
    'Pagos concurrentes que superan juntos el saldo solo deben aceptar el primero.');

  const pagoCruce = randomUUID();
  await invoke(a, 'SELECT public.erp_pagar_planilla($1,$2,40,$3,\'SED-LOCAL-A\',$4) AS resultado', [planillas[0], pagoCruce, fecha, `CROSS-${pagoCruce}`]);
  const reverso = randomUUID();
  const cruce = await Promise.all([
    intento(a, 'SELECT public.erp_revertir_pago_planilla($1,$2,$3,$4,$5) AS resultado', [pagoCruce, reverso, fecha, 'Cruce concurrente', `REC-${reverso}`]),
    intento(b, 'SELECT public.erp_pagar_planilla($1,$2,60,$3,\'SED-LOCAL-A\',$4) AS resultado', [planillas[0], randomUUID(), fecha, `PAY-${randomUUID()}`]),
  ]);
  exigir(cruce.every((x) => x.ok), 'Pago y reversión concurrentes deben serializarse sin saldo negativo ni error parcial.');
  const { rows: [saldo] } = await a.query(`SELECT p.total - coalesce(sum(pg.monto-coalesce(rv.monto,0)),0) AS saldo
    FROM private.planillas p LEFT JOIN private.planilla_pagos pg ON pg.planilla_id=p.id
    LEFT JOIN private.planilla_pago_reversiones rv ON rv.pago_id=pg.id WHERE p.id=$1 GROUP BY p.id`, [planillas[0]]);
  exigir(Number(saldo.saldo) === 40, 'El resultado concurrente pago/reversión debe conservar el saldo neto independiente de su orden.');
  console.log('Concurrencia real con dos ADM: emisión, reintentos, referencias duplicadas manual/transaccional, sobrepago y pago frente a reversión aprobados.');
} finally {
  await a.query('BEGIN');
  const cajaRows = await a.query(`SELECT caja_movimiento_id AS id FROM private.planilla_pagos WHERE planilla_id=ANY($1::uuid[])
    UNION SELECT caja_movimiento_id AS id FROM private.planilla_pago_reversiones WHERE pago_id IN
      (SELECT id FROM private.planilla_pagos WHERE planilla_id=ANY($1::uuid[]))`, [ids]);
  const manualRows = await a.query(`SELECT id FROM public.caja_movimientos WHERE concepto='Planilla de entrenadores'
    AND coalesce(origen,'manual')='manual' AND detalle LIKE 'MIXED-%'
    AND fecha >= $1::date`, [inicio]);
  await a.query('ALTER TABLE private.planilla_lineas DISABLE TRIGGER planilla_lineas_inmutables');
  await a.query('ALTER TABLE private.planillas DISABLE TRIGGER planillas_inmutables');
  await a.query('DELETE FROM private.planilla_pago_reversiones WHERE pago_id IN (SELECT id FROM private.planilla_pagos WHERE planilla_id=ANY($1::uuid[]))', [ids]);
  await a.query('DELETE FROM private.planilla_pagos WHERE planilla_id=ANY($1::uuid[])', [ids]);
  await a.query('DELETE FROM public.caja_movimientos WHERE id=ANY($1::text[]) OR id=ANY($2::text[])', [cajaRows.rows.map((x) => x.id), manualRows.rows.map((x) => x.id)]);
  await a.query('DELETE FROM private.planilla_lineas WHERE planilla_id=ANY($1::uuid[])', [ids]);
  await a.query('DELETE FROM private.planillas WHERE id=ANY($1::uuid[])', [ids]);
  await a.query('ALTER TABLE private.planillas ENABLE TRIGGER planillas_inmutables');
  await a.query('ALTER TABLE private.planilla_lineas ENABLE TRIGGER planilla_lineas_inmutables');
  await a.query('ALTER TABLE private.personal_vigencias_tarifarias DISABLE TRIGGER personal_vigencias_validar');
  await a.query('DELETE FROM private.personal_vigencias_tarifarias WHERE personal_id=$1', [personId]);
  await a.query('ALTER TABLE private.personal_vigencias_tarifarias ENABLE TRIGGER personal_vigencias_validar');
  await a.query('DELETE FROM public.personal_sedes WHERE personal_id=$1', [personId]);
  await a.query('ALTER TABLE public.personal DISABLE TRIGGER trg_validar_contrato_personal_en_cambios');
  await a.query('DELETE FROM public.personal WHERE id=$1', [personId]);
  await a.query('ALTER TABLE public.personal ENABLE TRIGGER trg_validar_contrato_personal_en_cambios');
  await a.query('COMMIT').catch(() => a.query('ROLLBACK'));
  await Promise.all([a.end(), b.end()]);
}
