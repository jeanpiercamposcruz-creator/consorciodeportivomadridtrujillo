import { expect, test } from '@playwright/test';

const url = process.env.ERP_URL;

type CuotaCalculada = { n: number; a: number; s: number; e: string };
type CronogramaResult = {
  matricula: { m: number; a: number; s: number };
  cuotas: CuotaCalculada[];
};
type Distribucion = { destino: string; cuota: number; monto: number };
type MovimientoCaja = {
  _id: string;
  d: string;
  t: 'I' | 'E';
  c?: string;
  k?: string;
  m: number;
  f?: string;
  ts?: string;
  sede?: string;
};
type Reversion = { originalId: string; sede?: string; monto: number };
type ERPWindow = Window & {
  cronograma: (input: {
    cm: number;
    cmen: number;
    mes: number;
    pag: number;
    fecha: string;
  }) => CronogramaResult;
  distribuirAbonoMatricula: (
    cm: number,
    cmen: number,
    meses: number,
    desde: number,
    hasta: number,
  ) => Distribucion[];
  calcularReversionesCaja: (
    caja: MovimientoCaja[],
    alumnoId: string,
    importe: number,
  ) => Reversion[];
};

test.describe('Lógica financiera de matrícula, cuotas y reversiones', () => {
  test.skip(!url, 'Requiere ERP_URL del Preview QA.');

  test.beforeEach(async ({ page }) => {
    await page.goto(url!, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => {
      const app = window as unknown as ERPWindow;
      return typeof app.cronograma === 'function' &&
        typeof app.distribuirAbonoMatricula === 'function' &&
        typeof app.calcularReversionesCaja === 'function';
    });
  });

  test('distribuye S/100, S/190 y S/230 primero a matrícula y luego a cuotas', async ({ page }) => {
    const results = await page.evaluate(() => {
      const app = window as unknown as ERPWindow;
      return [100, 190, 230].map((pagado) => {
        const result = app.cronograma({
          cm: 50,
          cmen: 90,
          mes: 2,
          pag: pagado,
          fecha: '2026-11-28',
        });
        return {
          matricula: result.matricula,
          cuotas: result.cuotas.map((cuota) => ({
            numero: cuota.n,
            abonado: cuota.a,
            saldo: cuota.s,
            estado: cuota.e,
          })),
        };
      });
    });

    expect(results[0]).toEqual({
      matricula: { m: 50, a: 50, s: 0 },
      cuotas: [
        { numero: 1, abonado: 50, saldo: 40, estado: 'Parcial' },
        { numero: 2, abonado: 0, saldo: 90, estado: 'Pendiente' },
      ],
    });
    expect(results[1].cuotas).toEqual([
      { numero: 1, abonado: 90, saldo: 0, estado: 'Pagada' },
      { numero: 2, abonado: 50, saldo: 40, estado: 'Parcial' },
    ]);
    expect(results[2].cuotas).toEqual([
      { numero: 1, abonado: 90, saldo: 0, estado: 'Pagada' },
      { numero: 2, abonado: 90, saldo: 0, estado: 'Pagada' },
    ]);
  });

  test('conserva el detalle de cada abono en orden y redondea a centavos', async ({ page }) => {
    const result = await page.evaluate(() => {
      const app = window as unknown as ERPWindow;
      const distribute = app.distribuirAbonoMatricula;
      return {
        primero: distribute(50, 90, 2, 0, 100),
        segundo: distribute(50, 90, 2, 100, 190),
        tercero: distribute(50, 90, 2, 190, 230),
        centavos: distribute(50, 90, 2, 0, 100.01),
        sinCambio: distribute(50, 90, 2, 100, 100),
      };
    });

    expect(result.primero).toEqual([
      { destino: 'Matrícula', cuota: 0, monto: 50 },
      { destino: 'Cuota', cuota: 1, monto: 50 },
    ]);
    expect(result.segundo).toEqual([
      { destino: 'Cuota', cuota: 1, monto: 40 },
      { destino: 'Cuota', cuota: 2, monto: 50 },
    ]);
    expect(result.tercero).toEqual([{ destino: 'Cuota', cuota: 2, monto: 40 }]);
    expect(result.centavos).toEqual([
      { destino: 'Matrícula', cuota: 0, monto: 50 },
      { destino: 'Cuota', cuota: 1, monto: 50.01 },
    ]);
    expect(result.sinCambio).toEqual([]);
  });

  test('revierte primero el ingreso más reciente, respeta reversiones previas y no muta caja', async ({ page }) => {
    const result = await page.evaluate(() => {
      const app = window as unknown as ERPWindow;
      const caja: MovimientoCaja[] = [
        // El orden recibido es deliberadamente distinto al cronológico.
        { _id: 'ingreso-2', sede: 'SED-ACTUAL', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 30, f: '2026-12-01', ts: '2026-12-01T12:00:00-05:00' },
        { _id: 'ingreso-1', sede: 'SED-ANTERIOR', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 70, f: '2026-12-01', ts: '2026-12-01T10:00:00-05:00' },
        { _id: 'reversa-previa', d: 'ALU-QA', t: 'E', k: 'reversion:ingreso-2', m: 20 },
      ];
      const before = JSON.stringify(caja);
      const partial = app.calcularReversionesCaja(caja, 'ALU-QA', 40);
      const insufficient = app.calcularReversionesCaja(caja, 'ALU-QA', 90);
      return {
        parcial: partial,
        insuficiente: insufficient,
        totalInsuficiente: insufficient.reduce((sum, item) => sum + item.monto, 0),
        unchanged: JSON.stringify(caja) === before,
      };
    });

    expect(result.parcial).toEqual([
      { originalId: 'ingreso-2', sede: 'SED-ACTUAL', monto: 10 },
      { originalId: 'ingreso-1', sede: 'SED-ANTERIOR', monto: 30 },
    ]);
    expect(result.totalInsuficiente).toBe(80);
    expect(result.insuficiente.reduce((sum, item) => sum + item.monto, 0)).toBe(80);
    expect(result.unchanged).toBeTruthy();
  });
});
