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

  test('ordena ingresos con hora real y fecha histórica en una misma escala LIFO', async ({ page }) => {
    const tramos = await page.evaluate(() => {
      const app = window as unknown as ERPWindow;
      const ingresos: MovimientoCaja[] = [
        { _id: 'z-legado', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 20, f: '2026-12-01', sede: 'SED-A' },
        { _id: 'a-reciente', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 30, f: '2026-12-01', ts: '2026-12-01T17:00:00Z', sede: 'SED-B' },
        { _id: 'm-previo', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 10, f: '2026-11-30', ts: '2026-12-01T04:59:59Z', sede: 'SED-C' },
      ];
      return app.calcularReversionesCaja(ingresos, 'ALU-QA', 55);
    });
    expect(tramos).toEqual([
      { originalId: 'a-reciente', sede: 'SED-B', monto: 30 },
      { originalId: 'z-legado', sede: 'SED-A', monto: 20 },
      { originalId: 'm-previo', sede: 'SED-C', monto: 5 },
    ]);
  });

  test('Calcular reversiones parciales LIFO (último ingreso primero) sin mutar ingresos ni exceder el saldo original', { tag: '@matriculas' }, async ({ page }) => {
    const resultado = await page.evaluate(() => {
      type Movimiento = { _id?: string; d: string; t: string; c: string; m: number; k?: string };
      const fn = (window as unknown as {
        calcularReversionesCaja: (caja: Movimiento[], id: string, importe: number) => { originalId: string; monto: number }[];
      }).calcularReversionesCaja;
      const movimientos: Movimiento[] = [
        { _id: 'ingreso-1', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 70 },
        { _id: 'ingreso-2', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 30 },
      ];
      const primera = fn(movimientos, 'ALU-QA', 40);
      primera.forEach((x) => movimientos.push({
        _id: 'egreso-' + movimientos.length, d: 'ALU-QA', t: 'E',
        c: 'Reversión de pago de matrícula', m: x.monto, k: 'reversion:' + x.originalId,
      }));
      const segunda = fn(movimientos, 'ALU-QA', 50);
      segunda.forEach((x) => movimientos.push({
        _id: 'egreso-' + movimientos.length, d: 'ALU-QA', t: 'E',
        c: 'Reversión de pago de matrícula', m: x.monto, k: 'reversion:' + x.originalId,
      }));
      const insuficiente = fn(movimientos, 'ALU-QA', 100);
      return {
        primera, segunda, insuficiente,
        originales: movimientos.filter((x) => x.t === 'I'),
        egresos: movimientos.filter((x) => x.t === 'E'),
      };
    });
    expect(resultado.primera).toEqual([
      { originalId: 'ingreso-2', monto: 30 },
      { originalId: 'ingreso-1', monto: 10 },
    ]);
    expect(resultado.segunda).toEqual([{ originalId: 'ingreso-1', monto: 50 }]);
    expect(resultado.insuficiente.reduce((s, x) => s + x.monto, 0)).toBe(10);
    expect(resultado.insuficiente.every((x) => x.monto > 0 && x.originalId)).toBeTruthy();
    expect(resultado.originales).toEqual([
      { _id: 'ingreso-1', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 70 },
      { _id: 'ingreso-2', d: 'ALU-QA', t: 'I', c: 'Matrícula / mensualidad', m: 30 },
    ]);
    expect(resultado.egresos.reduce((s, x) => s + x.m, 0)).toBe(90);
  });

  test('Reconocer ingresos con aplicación codificada y mostrar su trazabilidad en Caja', { tag: '@matriculas' }, async ({ page }) => {
    const resultado = await page.evaluate(() => {
      const cajaAuditoriaFn = (window as unknown as {
        cajaAuditoria: (movimiento: { k: string }) => string;
      }).cajaAuditoria;
      const reversasFn = (window as unknown as {
        calcularReversionesCaja: (
          caja: { _id: string; d: string; t: string; c: string; m: number; k: string }[],
          id: string,
          importe: number
        ) => { originalId: string; monto: number }[];
      }).calcularReversionesCaja;
      const aplicacion = encodeURIComponent(JSON.stringify([
        { destino: 'Matrícula', cuota: 0, monto: 50 },
        { destino: 'Cuota', cuota: 1, monto: 50 },
      ]));
      const ingreso = {
        _id: 'ingreso-auditado',
        d: 'ALU-QA',
        t: 'I',
        c: 'Abono matrícula',
        m: 100,
        k: 'matricula:ALU-QA|aplicacion:' + aplicacion,
      };
      return {
        detalle: cajaAuditoriaFn(ingreso),
        reversa: reversasFn([ingreso], 'ALU-QA', 25),
      };
    });
    expect(resultado.detalle).toContain('Matrícula');
    expect(resultado.detalle).toContain('Cuota 1');
    expect(resultado.reversa).toEqual([{ originalId: 'ingreso-auditado', monto: 25 }]);
  });
});
