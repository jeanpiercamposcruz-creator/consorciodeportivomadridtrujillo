import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const { Client } = createRequire(import.meta.url)('pg');
const url = process.env.ERP_SQL_TEST_URL;
if (!url) throw new Error('Falta ERP_SQL_TEST_URL para las pruebas de Personal y Planillas.');

const fechaCivilLima = (fecha) => {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(fecha).map(({ type, value }) => [type, value]));
  return `${partes.year}-${partes.month}-${partes.day}`;
};
const db = new Client({ connectionString: url });
const key = `QA-PP-${randomUUID()}`;
const hoy = fechaCivilLima(new Date());
const ayer = new Date(`${hoy}T12:00:00-05:00`);
ayer.setUTCDate(ayer.getUTCDate() - 1);
const fechaAyer = fechaCivilLima(ayer);
const fechaFutura = new Date(`${hoy}T12:00:00-05:00`);
fechaFutura.setUTCDate(fechaFutura.getUTCDate() + 14);
const inicioFuturo = fechaCivilLima(fechaFutura);
fechaFutura.setUTCDate(fechaFutura.getUTCDate() + 30);
const finFuturo = fechaCivilLima(fechaFutura);
const exigir = (ok, mensaje) => { if (!ok) throw new Error(mensaje); };

async function debeRechazar(sql, args, descripcion, codigo = '23514') {
  await db.query('SAVEPOINT caso_personal');
  let error;
  try { await db.query(sql, args); } catch (e) { error = e; }
  await db.query('ROLLBACK TO SAVEPOINT caso_personal');
  await db.query('RELEASE SAVEPOINT caso_personal');
  exigir(error?.code === codigo, `${descripcion}: se esperaba SQLSTATE ${codigo} y se obtuvo ${error?.code || 'éxito'}`);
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

  // Las vigencias nuevas comienzan hoy o en una fecha futura. El registro
  // legado no recibe tarifa retroactiva ni se usa para completar parámetros.
  const { rows: [adm] } = await db.query("SELECT user_id FROM public.perfiles WHERE rol='ADM' ORDER BY user_id LIMIT 1");
  exigir(adm?.user_id, 'Se requiere ADM sintético para las RPC de vigencia tarifaria.');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [adm.user_id]);
  const nuevo = `SELECT public.erp_registrar_vigencia_tarifaria_personal($1,'POR_HORAS',$2,'PEN',25.50,NULL,NULL,NULL,NULL) AS id`;
  const { rows: [primera] } = await db.query(nuevo, [`${key}-vigente`, hoy]);
  // Borrador horario: corte [inicio, primer día del siguiente mes), minutos
  // enteros, redondeo por línea y exclusión de asistencias futuras.
  const inicioMes = `${hoy.slice(0, 7)}-01`;
  const inicioMesSiguiente = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const diaCorte = ((new Date(`${inicioMesSiguiente}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const diaFutura = ((new Date(`${inicioFuturo}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  await db.query('INSERT INTO public.personal_sedes(id,personal_id,sede_id) VALUES ($1,$2,$3)',
    [`${key}-sede`, `${key}-vigente`, 'SED-LOCAL-A']);
  await db.query('INSERT INTO public.horario_profesores(id,horario_id,personal_id) VALUES ($1,$2,$3)',
    [`${key}-horario-personal`, 'HOR-LOCAL-HOY', `${key}-vigente`]);
  await db.query(`INSERT INTO public.horarios(id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado)
    VALUES ($1,'SED-LOCAL-A','DEP-LOCAL',$2,'20:00','20:30',$3,'Activo')`,
  [`${key}-horario-futuro`, Number(hoy.slice(0, 4)) - 16, String(diaFutura)]);
  await db.query('INSERT INTO public.horario_profesores(id,horario_id,personal_id) VALUES ($1,$2,$3)',
    [`${key}-horario-futuro-personal`, `${key}-horario-futuro`, `${key}-vigente`]);
  await db.query(`INSERT INTO public.horarios(id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado)
    VALUES ($1,'SED-LOCAL-A','DEP-LOCAL',$2,'21:00','22:00',$3,'Activo')`,
  [`${key}-horario-corte`, Number(hoy.slice(0, 4)) - 15, String(diaCorte)]);
  await db.query('INSERT INTO public.horario_profesores(id,horario_id,personal_id) VALUES ($1,$2,$3)',
    [`${key}-horario-corte-personal`, `${key}-horario-corte`, `${key}-vigente`]);
  await db.query(`INSERT INTO public.asistencias(id,fecha,tipo,personal_id,horario_id,asistio)
    VALUES ($1,$2,'P',$3,'HOR-LOCAL-HOY',true)`, [`${key}-asistencia`, hoy, `${key}-vigente`]);
  await db.query(`INSERT INTO public.asistencias(id,fecha,tipo,personal_id,horario_id,asistio)
    VALUES ($1,$2,'P',$3,$4,true)`, [`${key}-futura`, inicioFuturo, `${key}-vigente`, `${key}-horario-futuro`]);
  await db.query(`INSERT INTO public.asistencias(id,fecha,tipo,personal_id,horario_id,asistio)
    VALUES ($1,$2,'P',$3,$4,true)`, [`${key}-corte`, inicioMesSiguiente, `${key}-vigente`, `${key}-horario-corte`]);
  const { rows: [borrador] } = await db.query(
    'SELECT public.erp_crear_borrador_planilla($1,$2::date,$3::jsonb) AS id',
    [`${key}-vigente`, inicioMes, '{}']);
  await debeRechazar('SELECT public.erp_crear_borrador_planilla($1,$2::date,$3::jsonb)',
    [`${key}-vigente`, inicioMes, '{}'], 'Una persona no puede obtener dos borradores/emisiones en el mismo periodo', '23505');
  const { rows: [calculo] } = await db.query('SELECT public.erp_calcular_borrador_planilla($1) AS calculo', [borrador.id]);
  exigir(calculo.calculo.moneda === 'PEN' && calculo.calculo.total === 25.50
    && calculo.calculo.periodo_fin_exclusivo === inicioMesSiguiente
    && calculo.calculo.lineas.length === 1 && calculo.calculo.lineas[0].minutos === 60,
    'El borrador debe aplicar el corte mensual exclusivo, minutos enteros, redondeo y excluir fechas futuras.');
  const { rows: [emision] } = await db.query('SELECT public.erp_emitir_planilla($1) AS resultado', [borrador.id]);
  exigir(emision.resultado.estado === 'EMITIDA' && emision.resultado.total === 25.50,
    'La emisión debe congelar la tarifa y el importe calculado.');
  const pago1 = randomUUID();
  const pago2 = randomUUID();
  const devolucion = randomUUID();
  const fechaPago = hoy;
  const pagoParcial = await db.query(
    'SELECT public.erp_pagar_planilla($1,$2,$3,$4,$5,$6) AS resultado',
    [borrador.id, pago1, 10, fechaPago, 'SED-LOCAL-A', `QA ${pago1}`]);
  exigir(pagoParcial.rows[0].resultado.saldo === 15.5, 'El primer pago parcial debe reducir el saldo sin completar la planilla.');
  const reintentoPago = await db.query(
    'SELECT public.erp_pagar_planilla($1,$2,$3,$4,$5,$6) AS resultado',
    [borrador.id, pago1, 10, fechaPago, 'SED-LOCAL-A', `QA ${pago1}`]);
  exigir(reintentoPago.rows[0].resultado.repetido === true
    && (await db.query("SELECT count(*)::int AS n FROM public.caja_movimientos WHERE origen=$1", [`planilla-pago:${pago1}`])).rows[0].n === 1,
    'Repetir la clave idempotente debe devolver el mismo egreso único de Caja.');
  await debeRechazar('SELECT public.erp_pagar_planilla($1,$2,$3,$4,$5,$6)',
    [borrador.id, pago1, 11, fechaPago, 'SED-LOCAL-A', `QA ${pago1}`],
    'La misma clave de pago no acepta otro contenido', 'PT409');
  await debeRechazar('SELECT public.erp_pagar_planilla($1,$2,$3,$4,$5,$6)',
    [borrador.id, pago2, 15.51, fechaPago, 'SED-LOCAL-A', `QA ${pago2}`],
    'Un sobrepago parcial se rechaza', 'PT409');
  const pagoCompleto = await db.query(
    'SELECT public.erp_pagar_planilla($1,$2,$3,$4,$5,$6) AS resultado',
    [borrador.id, pago2, 15.5, fechaPago, 'SED-LOCAL-A', `QA ${pago2}`]);
  exigir(pagoCompleto.rows[0].resultado.saldo === 0, 'El pago del saldo exacto completa el pago neto de la planilla.');
  const reverso = await db.query('SELECT public.erp_revertir_pago_planilla($1,$2,$3,$4) AS resultado',
    [pago2, devolucion, fechaPago, 'Devolución QA recibida']);
  exigir(reverso.rows[0].resultado.saldo === 15.5
    && (await db.query('SELECT origen,tipo,monto FROM public.caja_movimientos WHERE id=$1', [reverso.rows[0].resultado.caja_id])).rows[0]?.origen === `planilla-reversion:${devolucion}`,
    'La devolución íntegra debe reabrir saldo y crear un ingreso enlazado al pago en Caja.');
  const reintentoReversion = await db.query('SELECT public.erp_revertir_pago_planilla($1,$2,$3,$4) AS resultado',
    [pago2, devolucion, fechaPago, 'Devolución QA recibida']);
  exigir(reintentoReversion.rows[0].resultado.repetido === true
    && (await db.query("SELECT count(*)::int AS n FROM public.caja_movimientos WHERE origen=$1", [`planilla-reversion:${devolucion}`])).rows[0].n === 1,
    'Repetir la clave de devolución conserva un único ingreso de Caja.');
  await debeRechazar('SELECT public.erp_revertir_pago_planilla($1,$2,$3,$4)',
    [pago2, randomUUID(), fechaPago, 'Devolución duplicada'], 'Un pago no admite dos devoluciones', '23505');
  const conciliacion = await db.query('SELECT public.erp_dashboard_planillas($1::date) AS datos', [inicioMes]);
  const reporte = conciliacion.rows[0].datos;
  const filaReporte = reporte.planillas.find((x) => x.id === borrador.id);
  exigir(filaReporte?.estado === 'EMITIDA' && Number(filaReporte.devengo) === 25.5
    && Number(filaReporte.pagado_neto) === 10 && Number(filaReporte.saldo) === 15.5,
    'El dashboard debe mostrar el devengo del periodo, pagos netos y saldo abierto por planilla.');
  exigir(Number(reporte.devengo) >= 25.5 && Number(reporte.efectivo_egresos) >= 25.5
    && Number(reporte.efectivo_recuperaciones) >= 15.5 && Number(reporte.saldo_periodo) >= 15.5,
    'El resumen debe separar devengo por servicio, egresos y recuperaciones efectivas, y saldo.');
  exigir(reporte.movimientos.some((x) => x.pago_id === pago1 && x.tipo === 'E')
    && reporte.movimientos.some((x) => x.pago_id === pago2 && x.tipo === 'E')
    && reporte.movimientos.some((x) => x.tipo === 'I' && x.planilla_id === borrador.id),
    'El detalle del Dashboard debe conservar vínculos a los tramos y sus recuperaciones de Caja.');
  await debeRechazar('SELECT public.erp_dashboard_planillas($1::date)', [`${inicioMes.slice(0, 7)}-02`],
    'La consulta de Dashboard exige un primer día de mes', '23514');
  const permisosDashboard = (await db.query(`SELECT
    has_function_privilege('authenticated','public.erp_dashboard_planillas(date)','EXECUTE') AS adm,
    NOT has_function_privilege('anon','public.erp_dashboard_planillas(date)','EXECUTE') AS anon`)).rows[0];
  exigir(permisosDashboard.adm && permisosDashboard.anon,
    'La lectura de conciliación debe estar disponible a usuarios autenticados y denegada a anon.');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [rec.user_id]);
  await debeRechazar('SELECT public.erp_dashboard_planillas($1::date)', [inicioMes],
    'El Dashboard de planillas no expone salarios a REC', '42501');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [adm.user_id]);
  await debeRechazar('SELECT public.erp_emitir_planilla($1)', [borrador.id], 'La misma planilla no se puede emitir dos veces', 'PT409');
  await debeRechazar('SELECT public.erp_actualizar_borrador_planilla($1,$2::jsonb)', [borrador.id, '{}'], 'Una emisión confirmada no admite cambiar sus parámetros', 'PT409');
  exigir((await db.query('SELECT count(*)::int AS n FROM private.planilla_lineas WHERE planilla_id=$1', [borrador.id])).rows[0].n === 1,
    'La doble emisión no debe crear líneas duplicadas.');
  const permisosPlanillas = (await db.query(`SELECT
    has_function_privilege('authenticated','public.erp_crear_borrador_planilla(text,date,jsonb)','EXECUTE')
      AND has_function_privilege('authenticated','public.erp_actualizar_borrador_planilla(uuid,jsonb)','EXECUTE')
      AND has_function_privilege('authenticated','public.erp_calcular_borrador_planilla(uuid)','EXECUTE')
      AND has_function_privilege('authenticated','public.erp_emitir_planilla(uuid)','EXECUTE')
      AND has_function_privilege('authenticated','public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text)','EXECUTE')
      AND has_function_privilege('authenticated','public.erp_revertir_pago_planilla(uuid,uuid,date,text)','EXECUTE') AS adm,
    NOT has_function_privilege('anon','public.erp_crear_borrador_planilla(text,date,jsonb)','EXECUTE')
      AND NOT has_function_privilege('anon','public.erp_actualizar_borrador_planilla(uuid,jsonb)','EXECUTE')
      AND NOT has_function_privilege('anon','public.erp_calcular_borrador_planilla(uuid)','EXECUTE')
      AND NOT has_function_privilege('anon','public.erp_emitir_planilla(uuid)','EXECUTE')
      AND NOT has_function_privilege('anon','public.erp_pagar_planilla(uuid,uuid,numeric,date,text,text)','EXECUTE')
      AND NOT has_function_privilege('anon','public.erp_revertir_pago_planilla(uuid,uuid,date,text)','EXECUTE') AS anon`)).rows[0];
  exigir(permisosPlanillas.adm === true && permisosPlanillas.anon === true,
    'Las RPC de borrador, cálculo y emisión deben ser autenticadas y no estar disponibles para anon.');
  const sinVigencia = await db.query('SELECT public.erp_crear_borrador_planilla($1,$2::date,$3::jsonb) AS id', [`${key}-nulo`, inicioMes, '{}']);
  await debeRechazar('SELECT public.erp_emitir_planilla($1)', [sinVigencia.rows[0].id], 'La emisión sin tarifas explícitas se bloquea', 'PT422');
  await debeRechazar(
    'SELECT public.erp_exigir_vigencia_tarifaria_personal($1,$2)', [`${key}-nulo`, hoy],
    'La operación sin configuración individual debe bloquearse', 'PT422');
  await debeRechazar(
    "SELECT public.erp_registrar_vigencia_tarifaria_personal($1,'MIXTA',$2,'PEN',NULL,NULL,NULL,NULL,NULL)", [`${key}-vigente`, finFuturo],
    'La modalidad mixta requiere sus parámetros explícitos');
  const { rows: [segunda] } = await db.query(
    "SELECT public.erp_registrar_vigencia_tarifaria_personal($1,'SUELDO_FIJO',$2,'PEN',NULL,1200,'MES',NULL,NULL) AS id",
    [`${key}-vigente`, inicioFuturo]);
  const anterior = await db.query('SELECT modalidad,tarifa_hora,vigente_hasta::text FROM private.personal_vigencias_tarifarias WHERE id=$1', [primera.id]);
  exigir(anterior.rows[0]?.modalidad === 'POR_HORAS' && anterior.rows[0]?.tarifa_hora === '25.50'
    && anterior.rows[0]?.vigente_hasta === inicioFuturo, 'El encadenamiento debe cerrar la vigencia anterior sin cambiar sus términos.');
  const actual = await db.query('SELECT modalidad,sueldo_fijo FROM public.erp_exigir_vigencia_tarifaria_personal($1,$2)', [`${key}-vigente`, inicioFuturo]);
  exigir(actual.rows.length === 1 && actual.rows[0].modalidad === 'SUELDO_FIJO'
    && actual.rows[0].sueldo_fijo === '1200.00', 'La fecha de corte debe resolver la versión nueva sin solape.');
  await debeRechazar(
    "SELECT public.erp_registrar_vigencia_tarifaria_personal($1,'POR_HORAS',$2,'PEN',30,NULL,NULL,NULL,NULL)", [`${key}-vigente`, hoy],
    'No se permite una vigencia superpuesta o fuera de orden', '23P01');
  await debeRechazar(
    'UPDATE private.personal_vigencias_tarifarias SET tarifa_hora=99 WHERE id=$1', [primera.id],
    'No se permite alterar una tarifa histórica', '55000');
  exigir((await db.query('SELECT has_function_privilege(\'authenticated\',\'public.erp_registrar_vigencia_tarifaria_personal(text,text,date,text,numeric,numeric,text,numeric,text)\',\'EXECUTE\') AS adm_rpc, has_function_privilege(\'anon\',\'public.erp_registrar_vigencia_tarifaria_personal(text,text,date,text,numeric,numeric,text,numeric,text)\',\'EXECUTE\') AS anon_rpc')).rows[0].adm_rpc === true
    && (await db.query('SELECT has_function_privilege(\'anon\',\'public.erp_exigir_vigencia_tarifaria_personal(text,date)\',\'EXECUTE\') AS anon_rpc')).rows[0].anon_rpc === false,
    'Las RPC tarifarias deben estar disponibles a autenticados y denegadas a anon.');
  exigir((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='private.personal_vigencias_tarifarias'::regclass")).rows[0].relrowsecurity,
    'La tabla privada debe tener RLS activa.');
  const { rows: [rec] } = await db.query("SELECT user_id FROM public.perfiles WHERE rol='REC' ORDER BY user_id LIMIT 1");
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [rec.user_id]);
  await debeRechazar(
    "SELECT public.erp_registrar_vigencia_tarifaria_personal($1,'POR_HORAS',$2,'PEN',25,NULL,NULL,NULL,NULL)", [`${key}-futuro`, finFuturo],
    'Un rol REC no puede configurar tarifas', '42501');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [adm.user_id]);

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
