/**
 * Concilia importes de horas estimadas con emisiones del mismo periodo de servicio.
 * Solo una emisión consume sus asistencias; vigencias y borradores no generan gasto.
 * Los importes se reciben en céntimos enteros.
 */
export function conciliarGastoPlanilla({ estimaciones, planillas }) {
  const emitidas = planillas.filter((p) => p.estado === 'EMITIDA');
  const cubiertas = new Set(emitidas.flatMap((p) => p.asistenciasCubiertas || []));
  const devengoEmitido = emitidas.reduce((sum, p) => sum + p.centimos, 0);
  const estimacionPendiente = estimaciones
    .filter((e) => !cubiertas.has(e.asistenciaId))
    .reduce((sum, e) => sum + e.centimos, 0);
  if (![devengoEmitido, estimacionPendiente].every(Number.isSafeInteger)) {
    throw new Error('Importe fuera de rango');
  }
  return {
    devengoEmitido,
    estimacionPendiente,
    gastoTotal: devengoEmitido + estimacionPendiente,
    asistenciasCubiertas: [...cubiertas].sort(),
  };
}
