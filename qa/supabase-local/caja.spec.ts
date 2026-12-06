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

async function autenticar(request: APIRequestContext, email = process.env.ERP_USER!) {
  const res = await request.post(supabase + '/auth/v1/token?grant_type=password', {
    headers: { apikey },
    data: { email, password: process.env.ERP_PASSWORD },
  });
  expect(res.status()).toBe(200);
  const { access_token } = await res.json();
  return { apikey, Authorization: 'Bearer ' + access_token };
}

test('Caja ADM conserva ingreso y egreso en dos sedes tras doble clic, respuesta perdida y recarga', tag, async ({ page, request }) => {
  const headers = await autenticar(request);
  const detalle = 'QA-CAJA-' + randomUUID();
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const abrir = () => page.getByRole('button', { name: 'Caja Chica y Finanzas', exact: true }).first().click();
  await abrir();
  const sede = page.locator('select[data-ch=asCs]');
  const registrar = page.getByRole('button', { name: 'Registrar movimiento', exact: true });

  await sede.selectOption(sedeA);
  await page.locator('#c_c').selectOption('Otros');
  for (const importe of ['0', '-1', '1.001', '100000']) {
    await page.locator('#c_m').fill(importe);
    await registrar.click();
    await expect(page.locator('#toast')).toContainText('Monto inválido');
  }
  await page.locator('#c_m').fill('12.50');
  await page.locator('#c_f').fill('2999-01-01');
  await registrar.click();
  await expect(page.locator('#toast')).toContainText('Fecha inválida');
  await page.locator('#c_f').fill(fecha);
  await page.locator('#c_d').fill(detalle);

  let escritura = 0;
  let clave = '';
  let reintento = '';
  await page.route(rpc, async (route) => {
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
  });
  await registrar.evaluate((boton: HTMLButtonElement) => {
    boton.click();
    boton.click();
  });
  await expect(page.getByRole('button', { name: 'Reintentar operación' })).toBeVisible();
  expect(escritura).toBe(1);
  await expect(page.locator('#mod')).toBeHidden();

  await page.reload();
  await abrir();
  await page.getByRole('button', { name: 'Reintentar operación' }).click();
  await expect(page.locator('#mod')).toBeVisible();
  expect(reintento).toBe(clave);
  await page.locator('#mod button[data-f=cl]').click();
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética A: S/ 12.50' })).toBeVisible();

  await sede.selectOption(sedeB);
  await page.locator('#c_t').selectOption('E');
  await page.locator('#c_c').selectOption('Compras');
  await page.locator('#c_f').fill(fecha);
  await page.locator('#c_d').fill(detalle);
  await page.locator('#c_m').fill('3.25');
  await registrar.click();
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética B: S/ -3.25' })).toBeVisible();

  await page.getByRole('row').filter({ hasText: detalle }).getByRole('button', { name: 'Revertir' }).click();
  await page.locator('#c_f').fill(fecha);
  await page.locator('#c_m').fill('3.25');
  await page.getByRole('button', { name: 'Confirmar reversión' }).click();
  await expect(page.getByRole('heading', { name: 'Saldo de Sede sintética B: S/ 0.00' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: detalle })).toHaveCount(2);

  await page.reload();
  await abrir();
  await sede.selectOption(sedeA);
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
});

test('Caja y sus RPC exigen un perfil ADM mediante Auth real', tag, async ({ request }) => {
  const datos = { p_id: randomUUID(), p_fecha: fecha, p_monto: 10, p_sede: sedeB, p_tipo: 'I', p_concepto: 'Otros', p_detalle: 'QA-ACCESO' };
  const headersAdm = await autenticar(request);
  const sembrado = await request.post(rpc, { headers: headersAdm, data: datos });
  expect(sembrado.status(), await sembrado.text()).toBe(200);
  for (const headers of [{ apikey }, await autenticar(request, 'rec@integracion.invalid'), await autenticar(request, 'ent@integracion.invalid')]) {
    const lectura = await request.get(rest + 'caja_movimientos?id=eq.' + datos.p_id, { headers });
    if (lectura.ok()) expect(await lectura.json()).toEqual([]);
    else expect([401, 403]).toContain(lectura.status());
    const lote = await request.post(rest + 'rpc/erp_obtener_lote', { headers, data: {} });
    expect([401, 403]).toContain(lote.status());
    const escritura = await request.post(rpc, { headers, data: { ...datos, p_id: randomUUID() } });
    expect([401, 403]).toContain(escritura.status());
    const directo = await request.post(rest + 'caja_movimientos', {
      headers,
      data: { id: randomUUID(), fecha, sede_id: sedeB, tipo: 'I', concepto: 'Otros', monto: 10, origen: 'manual' },
    });
    expect([401, 403]).toContain(directo.status());
  }
});
