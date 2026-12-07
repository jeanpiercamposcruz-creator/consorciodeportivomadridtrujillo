import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const rest = supabase + '/rest/v1/';
const rpc = rest + 'rpc/caja_registrar_manual';
const sedeA = 'SED-LOCAL-A';
const sedeB = 'SED-LOCAL-B';
const fecha = '2025-02-14';
const tag = { tag: '@integracion-local' };

const codigoError = async (res: { json: () => Promise<unknown>; text: () => Promise<string> }) => {
  const body = await res.json().catch(async () => ({ message: await res.text() }));
  return typeof body === 'object' && body !== null && 'code' in body
    ? String((body as { code: unknown }).code)
    : 'sin-SQLSTATE';
};

async function autenticar(request: APIRequestContext, email = process.env.ERP_USER!) {
  const res = await request.post(supabase + '/auth/v1/token?grant_type=password', {
    headers: { apikey },
    data: { email, password: process.env.ERP_PASSWORD },
  });
  expect(res.status()).toBe(200);
  const { access_token } = await res.json();
  return { apikey, Authorization: 'Bearer ' + access_token };
}

test('Caja ADM conserva ingreso y egreso en dos sedes tras doble clic, respuesta perdida y recarga', tag, async ({ page: inicial, context, request }) => {
  let page = inicial;
  const headers = await autenticar(request);
  const detalle = 'QA-CAJA-' + randomUUID();
  const iniciar = async () => {
    await page.goto('/');
    await page.locator('#lu').fill(process.env.ERP_USER!);
    await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  };
  await iniciar();
  const abrir = () => page.getByRole('button', { name: 'Caja Chica y Finanzas', exact: true }).first().click();
  await abrir();
  const sede = () => page.locator('select[data-ch=asCs]');
  const registrar = () => page.getByRole('button', { name: 'Registrar movimiento', exact: true });

  await sede().selectOption(sedeA);
  await page.locator('#c_c').selectOption('Otros');
  for (const importe of ['0', '-1', '1.001', '100000']) {
    await page.locator('#c_m').fill(importe);
    await registrar().click();
    await expect(page.locator('#toast')).toContainText('Monto inválido');
  }
  await page.locator('#c_m').fill('12.50');
  await page.locator('#c_f').fill('2999-01-01');
  await registrar().click();
  await expect(page.locator('#toast')).toContainText('Fecha inválida');
  await page.locator('#c_f').fill(fecha);
  await page.locator('#c_d').fill(detalle);

  let escritura = 0;
  let clave = '';
  let reintento = '';
  const observar = async (route: import('@playwright/test').Route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const id = route.request().postDataJSON().p_id;
    if (++escritura === 1) {
      clave = id;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
    } else {
      if (escritura === 2) reintento = id;
      await route.continue();
    }
  };
  await page.route(rpc, observar);
  await registrar().evaluate((boton: HTMLButtonElement) => {
    boton.click();
    boton.click();
  });
  await expect(page.getByRole('button', { name: 'Reintentar operación' })).toBeVisible();
  expect(escritura).toBe(1);
  await expect(page.locator('#mod')).toBeHidden();

  await page.reload();
  await abrir();
  await expect(page.getByRole('button', { name: 'Reintentar operación' })).toBeVisible();
  await page.close();
  page = await context.newPage();
  await page.route(rpc, observar);
  await iniciar();
  await abrir();
  await page.getByRole('button', { name: 'Reintentar operación' }).click();
  await expect(page.locator('#mod')).toBeVisible();
  expect(reintento).toBe(clave);
  await page.locator('#mod button[data-f=cl]').click();
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética A: S/ 12.50' })).toBeVisible();

  await sede().selectOption(sedeB);
  await page.locator('#c_t').selectOption('E');
  await page.locator('#c_c').selectOption('Compras');
  await page.locator('#c_f').fill(fecha);
  await page.locator('#c_d').fill(detalle);
  await page.locator('#c_m').fill('3.25');
  await registrar().click();
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética B: S/ -3.25' })).toBeVisible();

  await page.getByRole('row').filter({ hasText: detalle }).getByRole('button', { name: 'Revertir' }).click();
  await page.locator('#c_f').fill(fecha);
  await page.locator('#c_m').fill('3.25');
  await page.getByRole('button', { name: 'Confirmar reversión' }).click();
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética B: S/ 0.00' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: detalle })).toHaveCount(2);

  await page.reload();
  await abrir();
  await sede().selectOption(sedeA);
  await expect(page.getByRole('row').filter({ hasText: detalle })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética A: S/ 12.50' })).toBeVisible();
  const periodo = page.getByLabel('Mes del saldo');
  await periodo.fill('2025-03');
  await periodo.dispatchEvent('change');
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética A: S/ 0.00' })).toBeVisible();
  await periodo.fill('2025-02');
  await periodo.dispatchEvent('change');
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética A: S/ 12.50' })).toBeVisible();

  const filas = await request.get(rest + 'caja_movimientos?detalle=eq.' + detalle, { headers });
  expect(filas.status()).toBe(200);
  const datos = await filas.json();
  expect(datos).toHaveLength(3);
  const egreso = datos.find((x: { tipo: string }) => x.tipo === 'E');
  expect(datos).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: clave, fecha, sede_id: sedeA, monto: 12.50, tipo: 'I', origen: 'manual' }),
    expect.objectContaining({ fecha, sede_id: sedeB, monto: 3.25, tipo: 'E', concepto: 'Compras' }),
    expect.objectContaining({ fecha, sede_id: sedeB, monto: 3.25, tipo: 'I', origen: 'reversion-manual:' + egreso.id }),
  ]));
});

test('Caja valida escrituras y serializa reintentos y reversos parciales bajo PostgREST', tag, async ({ request }) => {
  const headers = await autenticar(request);
  const headersSegundo = await autenticar(request);
  const detalle = 'QA-CAJA-' + randomUUID();
  const datos = { p_id: randomUUID(), p_fecha: fecha, p_monto: 10, p_sede: sedeB, p_tipo: 'I', p_concepto: 'Otros', p_detalle: detalle };
  const post = (data: Record<string, unknown>, auth = headers) => request.post(rpc, { headers: auth, data });
  for (const invalido of [
    { p_fecha: null }, { p_fecha: '2025-02-30' }, { p_fecha: '2999-01-01' },
    { p_monto: 0 }, { p_monto: -1 }, { p_monto: 0.001 }, { p_monto: 100000 },
    { p_concepto: 'Compras' }, { p_concepto: 'Indumentaria' }, { p_tipo: null },
    { p_sede: null }, { p_sede: 'SED-NO-EXISTE' },
  ]) {
    expect([400, 409]).toContain((await post({ ...datos, ...invalido })).status());
  }
  const restManual = { id: datos.p_id, fecha, sede_id: sedeB, tipo: 'I', concepto: 'Otros', detalle, monto: 10 };
  for (const data of [restManual, { ...restManual, origen: 'manual', fecha: null }]) {
    const res = await request.post(rest + 'caja_movimientos', { headers, data });
    expect(res.status(), await res.text()).toBe(400);
  }
  const duplicados = await Promise.all([post(datos), post(datos, headersSegundo)]);
  for (const res of duplicados) {
    expect(res.status(), await res.text()).toBe(200);
  }
  const original = await duplicados[0].json();
  expect(await duplicados[1].json()).toEqual(original);
  expect((await post({ ...datos, p_monto: 9 })).status()).toBe(409);
  const reverso = (p_monto: number) => ({ p_id: randomUUID(), p_fecha: fecha, p_monto, p_original: original.id });
  const parcial = reverso(6);
  const competidor = reverso(6);
  const intentos = await Promise.all([post(parcial), post(competidor, headersSegundo)]);
  expect(intentos.map(r => r.status()).sort()).toEqual([200, 400]);
  const ganador = intentos[0].ok() ? parcial : competidor;
  expect((await post(ganador)).status()).toBe(200);
  expect((await post({ ...reverso(1), p_fecha: '2025-02-13' })).status()).toBe(400);
  expect((await post({ ...reverso(1), p_sede: sedeA })).status()).toBe(400);
  const total = await post(reverso(4));
  expect(total.status(), await total.text()).toBe(200);
  expect((await post(reverso(0.01))).status()).toBe(400);
  const originalRest = rest + 'caja_movimientos?id=eq.' + original.id;
  for (const fila of [original, await total.json()]) {
    const ruta = rest + 'caja_movimientos?id=eq.' + fila.id;
    expect((await request.patch(ruta, { headers, data: { monto: 1 } })).status()).toBe(400);
    expect((await request.delete(ruta, { headers })).status()).toBe(400);
    for (const cambio of [{ update: [{ ...fila, monto: 1 }] }, { delete: [fila.id] }]) {
      const res = await request.post(rest + 'rpc/erp_persistir_lote', {
        headers, data: { p_payload: [{ name: 'caja_movimientos', ...cambio }] },
      });
      expect(res.status(), await res.text()).toBe(400);
    }
  }
  const lectura = await request.get(originalRest, { headers });
  expect(await lectura.json()).toEqual([original]);
  const filas = await request.get(rest + 'caja_movimientos?detalle=eq.' + detalle, { headers });
  expect(filas.status()).toBe(200);
  const datosFinales: Array<{ monto: number; tipo: string; sede_id: string }> = await filas.json();
  expect(datosFinales).toHaveLength(3);
  expect(datosFinales.every((x) => x.sede_id === sedeB)).toBe(true);
  expect(datosFinales.reduce((s, x) => s + (x.tipo === 'I' ? x.monto : -x.monto), 0)).toBe(0);

  const operacionIgual = { ...datos, p_id: randomUUID(), p_detalle: detalle + '-intencional' };
  const intencionales = await Promise.all([post(operacionIgual), post({ ...operacionIgual, p_id: randomUUID() }, headersSegundo)]);
  for (const res of intencionales) expect(res.status(), await res.text()).toBe(200);
  const [uno, dos] = await Promise.all(intencionales.map(r => r.json()));
  expect(uno.id).not.toBe(dos.id);
  const persistidos = await request.get(rest + 'caja_movimientos?detalle=eq.' + operacionIgual.p_detalle, { headers });
  expect(persistidos.status()).toBe(200);
  expect(await persistidos.json()).toEqual(expect.arrayContaining([uno, dos]));
  expect(await persistidos.json()).toHaveLength(2);
});

test('Caja y sus RPC exigen un perfil ADM mediante Auth real', tag, async ({ request }) => {
  const detalle = 'QA-ACCESO-' + randomUUID();
  const datos = { p_id: randomUUID(), p_fecha: fecha, p_monto: 10, p_sede: sedeB, p_tipo: 'I', p_concepto: 'Otros', p_detalle: detalle };
  const headersAdm = await autenticar(request);
  const sembrado = await request.post(rpc, { headers: headersAdm, data: datos });
  expect(sembrado.status(), await sembrado.text()).toBe(200);
  const intentos: string[] = [];
  for (const [rol, headers] of [['anon', { apikey }], ['REC', await autenticar(request, 'rec@integracion.invalid')], ['ENT', await autenticar(request, 'ent@integracion.invalid')]] as const) {
    const rpcId = randomUUID();
    const lectura = await request.get(rest + 'caja_movimientos?id=eq.' + datos.p_id, { headers });
    if (lectura.ok()) expect(await lectura.json()).toEqual([]);
    else expect([401, 403]).toContain(lectura.status());
    const lote = await request.post(rest + 'rpc/erp_obtener_lote', { headers, data: {} });
    expect([400, 401, 403]).toContain(lote.status());
    expect(await codigoError(lote), `${rol}: lectura protegida debe exponer SQLSTATE`).toBe('42501');
    const escritura = await request.post(rpc, { headers, data: { ...datos, p_id: rpcId, p_detalle: detalle + '-' + rol } });
    expect([400, 401, 403]).toContain(escritura.status());
    expect(await codigoError(escritura), `${rol}: RPC de Caja debe exponer SQLSTATE`).toBe('42501');
    intentos.push(rpcId);
    const directo = await request.post(rest + 'caja_movimientos', {
      headers,
      data: { id: randomUUID(), fecha, sede_id: sedeB, tipo: 'I', concepto: 'Otros', detalle: detalle + '-directo-' + rol, monto: 10, origen: 'manual' },
    });
    expect([400, 401, 403]).toContain(directo.status());
    expect(await codigoError(directo), `${rol}: escritura directa debe exponer SQLSTATE`).toBe('42501');
  }
  const residuos = await Promise.all(intentos.map((id) => request.get(rest + 'caja_movimientos?id=eq.' + id, { headers: headersAdm })));
  for (const lectura of residuos) {
    expect(lectura.status()).toBe(200);
    expect(await lectura.json()).toEqual([]);
  }
  const porDetalle = await request.get(rest + 'caja_movimientos?detalle=like.' + encodeURIComponent(detalle + '-%'), { headers: headersAdm });
  expect(porDetalle.status()).toBe(200);
  expect(await porDetalle.json()).toHaveLength(0);
});

test('Conciliar y exportar Caja global y por sede con el ledger tras recargar', tag, async ({ page, context, request }) => {
  const headers = await autenticar(request);
  const asientos = [
    { p_sede: sedeA, p_fecha: '2024-01-31', p_tipo: 'I', p_monto: 20.35 },
    { p_sede: sedeB, p_fecha: '2024-01-31', p_tipo: 'E', p_monto: 5.20 },
    { p_sede: sedeA, p_fecha: '2024-02-01', p_tipo: 'E', p_monto: 23.45 },
    { p_sede: sedeB, p_fecha: '2024-02-29', p_tipo: 'I', p_monto: 30.01 },
  ];
  for (const asiento of asientos) {
    const res = await request.post(rpc, {
      headers,
      data: { ...asiento, p_id: randomUUID(), p_concepto: 'Otros', p_detalle: 'QA-CONCILIACION' },
    });
    expect(res.status(), await res.text()).toBe(200);
  }

  type Fila = { sede_id: string; fecha: string; tipo: 'I' | 'E'; monto: number };
  const res = await request.get(rest + 'caja_movimientos?select=sede_id,fecha,tipo,monto', { headers });
  expect(res.status()).toBe(200);
  const ledger: Fila[] = await res.json();
  const saldoLedger = (sede: string, desde: string, hasta: string) => {
    const filas = ledger.filter(f => (!sede || f.sede_id === sede) && f.fecha >= desde && f.fecha < hasta);
    const total = (tipo: Fila['tipo']) => filas.filter(f => f.tipo === tipo).reduce((suma, f) => suma + f.monto, 0);
    return { saldo: (total('I') - total('E')).toFixed(2), filas: filas.length };
  };

  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const abrir = () => page.getByRole('button', { name: 'Caja Chica y Finanzas', exact: true }).first().click();
  const selectorSede = page.locator('select[data-ch=asCs]');
  const periodo = page.getByLabel('Mes del saldo');
  const comprobar = async () => {
    for (const [sede, nombre] of [['', 'Saldo global'], [sedeA, 'Saldo de Sede sintética A'], [sedeB, 'Saldo de Sede sintética B']]) {
      await selectorSede.selectOption(sede ? { value: sede } : { label: 'Todas las sedes' });
      await expect(page.getByRole('button', { name: 'Registrar movimiento' })).toHaveCount(sede ? 1 : 0);
      for (const [mes, desde, hasta] of [
        ['', '', '9999'], ['2024-01', '2024-01-01', '2024-02-01'],
        ['2024-02', '2024-02-01', '2024-03-01'], ['2024-03', '2024-03-01', '2024-04-01'],
      ]) {
        await periodo.fill(mes);
        await periodo.dispatchEvent('change');
        const esperado = saldoLedger(sede, desde, hasta);
        await expect(page.getByRole('heading', { name: nombre + ': S/ ' + esperado.saldo, exact: true })).toBeVisible();
        await expect(page.getByRole('row').filter({ hasText: 'QA-CONCILIACION' })).toHaveCount(
          asientos.filter(f => (!sede || f.p_sede === sede) && f.p_fecha >= desde && f.p_fecha < hasta).length,
        );
      }
    }
  };
  expect(saldoLedger('', '2024-01-01', '2024-02-01')).toEqual({ saldo: '15.15', filas: 2 });
  expect(saldoLedger('', '2024-02-01', '2024-03-01')).toEqual({ saldo: '6.56', filas: 2 });
  await abrir();
  await comprobar();
  await page.reload();
  await abrir();
  await comprobar();

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const cabecera = 'Fecha\tSede\tTipo\tConcepto\tDetalle\tMonto (S/)';
  const exportar = async (sede: string, mes: string, esperadas: string[]) => {
    await selectorSede.selectOption(sede ? { value: sede } : { label: 'Todas las sedes' });
    await periodo.fill(mes);
    await periodo.dispatchEvent('change');
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.getByRole('button', { name: 'Copiar para Excel' }).click();
    await expect.poll(async () => {
      const texto = await page.evaluate(() => navigator.clipboard.readText());
      const [header, ...filas] = texto.trimEnd().split('\n');
      return { header, filas: filas.sort() };
    }).toEqual({ header: cabecera, filas: esperadas.toSorted() });
    const filasHtml = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const html = await (await item.getType('text/html')).text();
      const tabla = new DOMParser().parseFromString(html, 'text/html');
      return Array.from(tabla.querySelectorAll('tr'), fila => fila.textContent);
    });
    expect(filasHtml).toHaveLength(esperadas.length + 1);
    expect(filasHtml.slice(1).sort()).toEqual(esperadas.map(f => f.replaceAll('\t', '')).sort());
  };
  await exportar('', '2024-01', [
    '2024-01-31\tSede sintética A\tIngreso\tOtros\tQA-CONCILIACION\t20.35',
    '2024-01-31\tSede sintética B\tEgreso\tOtros\tQA-CONCILIACION\t5.2',
  ]);
  await exportar(sedeA, '2024-02', ['2024-02-01\tSede sintética A\tEgreso\tOtros\tQA-CONCILIACION\t23.45']);
  await exportar('', '2024-03', []);
});

declare const S: { sedes: Array<{ id: string }> };
declare function gerRow(sede: { id: string }, mes: string): {
  ing: number; eg: number; al: number; pl: number; u: number;
};
declare function uMes(mes: string): { ing: number; u: number };

test('Un egreso legado puede revertirse sin cambiar el histórico ni inflar los reportes', tag, async ({ page, request }) => {
  const headers = await autenticar(request);
  const sede = 'SED-LOCAL-LEGADO';
  const idLegado = 'CAJA-LOCAL-LEGADO';
  const ruta = rest + 'caja_movimientos?id=eq.' + idLegado;
  const leerLegado = async () => {
    const res = await request.get(ruta, { headers });
    expect(res.status()).toBe(200);
    return res.json();
  };
  const antes = await leerLegado();
  expect(antes).toEqual([expect.objectContaining({
    id: idLegado, origen: null, monto: 12.35, detalle: null, sede_id: sede,
  })]);

  const alta = async (data: Record<string, unknown>) => {
    const res = await request.post(rpc, { headers, data: { p_id: randomUUID(), p_fecha: '2023-01-02', ...data } });
    expect(res.status(), await res.text()).toBe(200);
    return res.json();
  };
  await alta({ p_sede: sede, p_tipo: 'I', p_concepto: 'Otros', p_monto: 100 });
  const planilla = await alta({ p_sede: sede, p_tipo: 'E', p_concepto: 'Planilla de entrenadores', p_monto: 8 });
  await alta({ p_sede: sede, p_tipo: 'E', p_concepto: 'Compras', p_monto: 3 });
  await alta({ p_original: planilla.id, p_monto: 8 });

  const patch = await request.patch(ruta, { headers, data: { origen: 'manual' } });
  expect(patch.status()).toBe(400);
  expect((await patch.json()).code).toBe('23514');
  const borrado = await request.delete(ruta, { headers });
  expect(borrado.status()).toBe(400);
  expect((await borrado.json()).code).toBe('23514');

  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const abrir = () => page.getByRole('button', { name: 'Caja Chica y Finanzas', exact: true }).first().click();
  await abrir();
  await page.locator('select[data-ch=asCs]').selectOption(sede);
  const fila = page.getByRole('row').filter({ hasText: 'Pago de alquiler' });
  await expect(fila).toContainText('12.35');
  await fila.getByRole('button', { name: 'Revertir' }).click();
  await page.locator('#c_f').fill('2023-02-01');
  await page.locator('#c_m').fill('12.35');
  await page.getByRole('button', { name: 'Confirmar reversión' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Reversión del movimiento ' + idLegado })).toBeVisible();
  await expect(fila.getByRole('button', { name: 'Revertir' })).toHaveCount(0);
  expect(await leerLegado()).toEqual(antes);
  const reversos = await request.get(rest + 'caja_movimientos?origen=eq.reversion-manual:' + idLegado, { headers });
  expect(reversos.status()).toBe(200);
  expect(await reversos.json()).toEqual([expect.objectContaining({
    fecha: '2023-02-01', tipo: 'I', monto: 12.35, sede_id: sede, detalle: null,
  })]);

  const esperado = [
    // El fixture legacy de indumentaria de enero aporta S/19.99 de ingreso y
    // S/9.99 de utilidad neta a los reportes de esa sede.
    { sede: { ing: 119.99, eg: 3, pl: 8, al: 20, u: 78.99 }, global: { ing: 119.99, u: 78.99 } },
    { sede: { ing: 0, eg: 0, pl: 0, al: 20, u: -20 }, global: { ing: 0, u: -20 } },
  ];
  const comprobarReportes = async () => {
    const resultados = await page.evaluate(id => {
      const sucursal = S.sedes.find(s => s.id === id)!;
      return ['2023-01', '2023-02'].map(mes => ({
        sede: gerRow(sucursal, mes), global: uMes(mes),
      }));
    }, sede);
    expect(resultados).toMatchObject(esperado);
  };
  await comprobarReportes();
  await page.reload();
  await abrir();
  await comprobarReportes();
});
