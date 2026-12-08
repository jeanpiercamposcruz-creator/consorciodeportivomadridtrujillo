/** Proyección pura de eventos confirmados; los importes están en céntimos enteros. */
export function proyectarSaldosPlanilla(eventos) {
  const meses = new Map();
  const ids = new Set();
  const tipos = new Set(['DEVENGO', 'AJUSTE', 'PAGO', 'REVERSO_PAGO']);
  for (const evento of eventos) {
    const { id, tipo, centimos, fechaContable } = evento;
    if (!id || ids.has(id)) throw new Error('El identificador del evento debe ser único');
    ids.add(id);
    if (!tipos.has(tipo) || !Number.isSafeInteger(centimos) || centimos === 0 || (tipo !== 'AJUSTE' && centimos < 0)) {
      throw new Error('Evento o importe inválido');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaContable) || Number.isNaN(Date.parse(fechaContable + 'T00:00:00Z')) || new Date(fechaContable + 'T00:00:00Z').toISOString().slice(0, 10) !== fechaContable) {
      throw new Error('Fecha contable inválida');
    }
    const mes = fechaContable.slice(0, 7);
    const fila = meses.get(mes) || { mes, devengo: 0, pagosNetos: 0 };
    if (tipo === 'DEVENGO' || tipo === 'AJUSTE') fila.devengo += centimos;
    else fila.pagosNetos += tipo === 'PAGO' ? centimos : -centimos;
    if (!Number.isSafeInteger(fila.devengo) || !Number.isSafeInteger(fila.pagosNetos)) throw new Error('Importe fuera de rango');
    meses.set(mes, fila);
  }
  let saldo = 0;
  return [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((fila) => {
    const saldoInicial = saldo;
    saldo += fila.devengo - fila.pagosNetos;
    if (!Number.isSafeInteger(saldo)) throw new Error('Saldo fuera de rango');
    return { ...fila, saldoInicial, saldoFinal: saldo };
  });
}
