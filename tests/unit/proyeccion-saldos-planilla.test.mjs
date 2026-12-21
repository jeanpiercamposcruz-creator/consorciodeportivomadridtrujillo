import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proyectarSaldosPlanilla } from '../../lib/proyeccion-saldos-planilla.mjs';
import { conciliarGastoPlanilla } from '../../lib/conciliar-gasto-planilla.mjs';

test('conserva el cierre y atribuye pagos, reversos y ajustes al mes efectivo', () => {
  const eventos = [
    { id: 'd', tipo: 'DEVENGO', centimos: 124000, fechaContable: '2026-11-30' },
    { id: 'p1', tipo: 'PAGO', centimos: 50000, fechaContable: '2026-11-30' },
    { id: 'p2', tipo: 'PAGO', centimos: 74000, fechaContable: '2026-12-05' },
    { id: 'r2', tipo: 'REVERSO_PAGO', centimos: 74000, fechaContable: '2026-12-06' },
    { id: 'r1', tipo: 'REVERSO_PAGO', centimos: 50000, fechaContable: '2026-12-07' },
    { id: 'a', tipo: 'AJUSTE', centimos: -124000, fechaContable: '2026-12-07' },
  ];
  assert.deepEqual(proyectarSaldosPlanilla(eventos.reverse()), [
    { mes: '2026-11', devengo: 124000, pagosNetos: 50000, saldoInicial: 0, saldoFinal: 74000 },
    { mes: '2026-12', devengo: -124000, pagosNetos: -50000, saldoInicial: 74000, saldoFinal: 0 },
  ]);
});

test('rechaza fechas imposibles, duplicados y fracciones de céntimo', () => {
  const e = { id: '1', tipo: 'PAGO', centimos: 1, fechaContable: '2026-02-28' };
  assert.throws(() => proyectarSaldosPlanilla([e, e]));
  assert.throws(() => proyectarSaldosPlanilla([{ ...e, fechaContable: '2026-02-30' }]));
  assert.throws(() => proyectarSaldosPlanilla([{ ...e, centimos: 0.5 }]));
});

test('concilia importes independientes por entrenador y sede en meses consecutivos', () => {
  const casos = [
    {
      entrenador: 'entrenador-a', sede: 'sede-centro',
      eventos: [
        { id: 'a-centro-nov-devengo', tipo: 'DEVENGO', centimos: 120000, fechaContable: '2026-11-30' },
        { id: 'a-centro-nov-pago', tipo: 'PAGO', centimos: 80000, fechaContable: '2026-11-30' },
        { id: 'a-centro-dic-pago', tipo: 'PAGO', centimos: 40000, fechaContable: '2026-12-05' },
      ],
      esperado: [
        { mes: '2026-11', devengo: 120000, pagosNetos: 80000, saldoInicial: 0, saldoFinal: 40000 },
        { mes: '2026-12', devengo: 0, pagosNetos: 40000, saldoInicial: 40000, saldoFinal: 0 },
      ],
    },
    {
      entrenador: 'entrenador-a', sede: 'sede-norte',
      eventos: [
        { id: 'a-norte-nov-devengo', tipo: 'DEVENGO', centimos: 30000, fechaContable: '2026-11-30' },
        { id: 'a-norte-dic-devengo', tipo: 'DEVENGO', centimos: 20000, fechaContable: '2026-12-31' },
        { id: 'a-norte-dic-pago', tipo: 'PAGO', centimos: 10000, fechaContable: '2026-12-31' },
      ],
      esperado: [
        { mes: '2026-11', devengo: 30000, pagosNetos: 0, saldoInicial: 0, saldoFinal: 30000 },
        { mes: '2026-12', devengo: 20000, pagosNetos: 10000, saldoInicial: 30000, saldoFinal: 40000 },
      ],
    },
    {
      entrenador: 'entrenador-b', sede: 'sede-centro',
      eventos: [
        { id: 'b-centro-nov-devengo', tipo: 'DEVENGO', centimos: 55000, fechaContable: '2026-11-30' },
        { id: 'b-centro-nov-pago', tipo: 'PAGO', centimos: 55000, fechaContable: '2026-11-30' },
        { id: 'b-centro-dic-devengo', tipo: 'DEVENGO', centimos: 62500, fechaContable: '2026-12-31' },
        { id: 'b-centro-dic-pago', tipo: 'PAGO', centimos: 20000, fechaContable: '2026-12-31' },
      ],
      esperado: [
        { mes: '2026-11', devengo: 55000, pagosNetos: 55000, saldoInicial: 0, saldoFinal: 0 },
        { mes: '2026-12', devengo: 62500, pagosNetos: 20000, saldoInicial: 0, saldoFinal: 42500 },
      ],
    },
    {
      entrenador: 'entrenador-c', sede: 'sede-sur',
      eventos: [
        { id: 'c-sur-dic-devengo', tipo: 'DEVENGO', centimos: 90000, fechaContable: '2026-12-31' },
        { id: 'c-sur-dic-pago', tipo: 'PAGO', centimos: 30000, fechaContable: '2026-12-31' },
      ],
      esperado: [
        { mes: '2026-12', devengo: 90000, pagosNetos: 30000, saldoInicial: 0, saldoFinal: 60000 },
      ],
    },
  ];

  const resultados = casos.map(({ entrenador, sede, eventos }) => ({
    entrenador,
    sede,
    meses: proyectarSaldosPlanilla(eventos),
  }));
  assert.deepEqual(resultados, casos.map(({ entrenador, sede, esperado }) => ({
    entrenador,
    sede,
    meses: esperado,
  })));

  const totales = resultados.flatMap(({ meses }) => meses).reduce((porMes, fila) => {
    const total = porMes.get(fila.mes) ?? { devengo: 0, pagosNetos: 0, saldoFinal: 0 };
    total.devengo += fila.devengo;
    total.pagosNetos += fila.pagosNetos;
    total.saldoFinal += fila.saldoFinal;
    porMes.set(fila.mes, total);
    return porMes;
  }, new Map());
  assert.deepEqual([...totales], [
    ['2026-11', { devengo: 205000, pagosNetos: 135000, saldoFinal: 70000 }],
    ['2026-12', { devengo: 172500, pagosNetos: 100000, saldoFinal: 142500 }],
  ]);
});

test('una vigencia y un borrador sin emisión conservan toda la estimación', () => {
  const resultado = conciliarGastoPlanilla({
    estimaciones: [
      { asistenciaId: 'a-1', centimos: 6000 },
      { asistenciaId: 'a-2', centimos: 4000 },
    ],
    planillas: [{ estado: 'BORRADOR', centimos: 6000, asistenciasCubiertas: ['a-1'] }],
  });
  assert.deepEqual(resultado, {
    devengoEmitido: 0,
    estimacionPendiente: 10000,
    gastoTotal: 10000,
    asistenciasCubiertas: [],
  });
});

test('periodo parcialmente formalizado suma emisión y solo horas aún no cubiertas', () => {
  const resultado = conciliarGastoPlanilla({
    estimaciones: [
      { asistenciaId: 'a-1', centimos: 6000 },
      { asistenciaId: 'a-2', centimos: 4000 },
      { asistenciaId: 'a-3', centimos: 5000 },
    ],
    planillas: [
      { estado: 'BORRADOR', centimos: 9000, asistenciasCubiertas: ['a-2', 'a-3'] },
      { estado: 'EMITIDA', centimos: 6000, asistenciasCubiertas: ['a-1'] },
    ],
  });
  assert.deepEqual(resultado, {
    devengoEmitido: 6000,
    estimacionPendiente: 9000,
    gastoTotal: 15000,
    asistenciasCubiertas: ['a-1'],
  });
});

test('emisión posterior se contabiliza después del cierre sin reescribirlo', () => {
  const resultado = proyectarSaldosPlanilla([
    // Servicio en noviembre; emisión y contabilización efectiva en diciembre.
    { id: 'emision-tardia', tipo: 'DEVENGO', centimos: 124000, fechaContable: '2026-12-02' },
    { id: 'pago-parcial', tipo: 'PAGO', centimos: 50000, fechaContable: '2026-12-05' },
  ]);
  assert.deepEqual(resultado, [
    { mes: '2026-12', devengo: 124000, pagosNetos: 50000, saldoInicial: 0, saldoFinal: 74000 },
  ]);
  assert.equal(resultado.find((x) => x.mes === '2026-11'), undefined);
});
