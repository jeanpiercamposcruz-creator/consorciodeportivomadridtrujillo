import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proyectarSaldosPlanilla } from '../../lib/proyeccion-saldos-planilla.mjs';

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
