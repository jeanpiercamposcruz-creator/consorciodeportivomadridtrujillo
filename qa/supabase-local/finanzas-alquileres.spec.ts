import { expect, test } from '@playwright/test';

declare const S: { sedes: Array<{ id: string }> };
declare function costoSedeEnMes(sede: { id: string }, mes: string): number;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const limaMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date()).slice(0, 7);
const amount = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

test('Finanzas y Dashboard Gerencial concilian alquiler contractual sin duplicar Caja', { tag: '@finanzas-alquileres' }, async ({ page, request }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const login = page.waitForResponse((r) => r.url() === supabaseUrl + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const auth = await login;
  expect(auth.status()).toBe(200);
  const { access_token: token } = await auth.json();
  const headers = { apikey, Authorization: 'Bearer ' + token };

  const sedeResponse = await request.get(`${supabaseUrl}/rest/v1/sedes?id=eq.SED-QA-R2-FIN&select=id,nombre,costo_mensual`, { headers });
  expect(sedeResponse.status()).toBe(200);
  const [sede] = await sedeResponse.json() as Array<{ id: string; nombre: string; costo_mensual: number | string }>;
  expect(sede).toMatchObject({ id: 'SED-QA-R2-FIN', nombre: 'Sede QA conciliación Ronda 2' });
  expect(Number(sede.costo_mensual)).toBe(10);

  const contratoResponse = await request.get(`${supabaseUrl}/rest/v1/contratos_alquiler?id=eq.QA-R2-CTR-FIN&select=monto_mensual,vigente`, { headers });
  expect(contratoResponse.status()).toBe(200);
  const [contrato] = await contratoResponse.json() as Array<{ monto_mensual: number | string; vigente: boolean }>;
  expect(Number(contrato.monto_mensual)).toBe(120);
  expect(contrato.vigente).toBe(true);

  const historicId = 'QA-R2-CTR-HIST';
  const historicPath = `${supabaseUrl}/rest/v1/contratos_alquiler?id=eq.${historicId}`;
  const historicRows = await request.get(`${historicPath}&select=id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente`, { headers });
  expect(historicRows.status()).toBe(200);
  const [historic] = await historicRows.json() as Array<Record<string, unknown>>;
  const patchHistoric = await request.patch(historicPath, { headers, data: { monto_mensual: 90 } });
  expect(patchHistoric.status()).toBe(400);
  expect(await patchHistoric.json()).toMatchObject({ code: '23514' });
  const deleteHistoric = await request.delete(historicPath, { headers });
  expect(deleteHistoric.status()).toBe(400);
  expect(await deleteHistoric.json()).toMatchObject({ code: '23514' });
  const rpcUpdateHistoric = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
    headers,
    data: { p_payload: [{ name: 'contratos_alquiler', insert: [], update: [{ ...historic, monto_mensual: 90 }], delete: [] }] },
  });
  expect(rpcUpdateHistoric.status()).toBe(400);
  expect(await rpcUpdateHistoric.json()).toMatchObject({ code: '23514' });
  const rpcDeleteHistoric = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
    headers,
    data: { p_payload: [{ name: 'contratos_alquiler', insert: [], update: [], delete: [historicId] }] },
  });
  expect(rpcDeleteHistoric.status()).toBe(400);
  expect(await rpcDeleteHistoric.json()).toMatchObject({ code: '23514' });
  const historicAfter = await request.get(historicPath + '&select=id,monto_mensual', { headers });
  expect(historicAfter.status()).toBe(200);
  const [unchangedHistoric] = await historicAfter.json() as Array<{ id: string; monto_mensual: number | string }>;
  expect(unchangedHistoric.id).toBe(historicId);
  expect(Number(unchangedHistoric.monto_mensual)).toBe(80);

  const boundary = await request.get(`${supabaseUrl}/rest/v1/sedes?id=eq.SED-QA-R2-BOUND&select=id,costo_mensual`, { headers });
  expect(boundary.status()).toBe(200);
  const [boundarySede] = await boundary.json() as Array<{ id: string }>;
  const boundaryContracts = await request.get(`${supabaseUrl}/rest/v1/contratos_alquiler?sede_id=eq.${boundarySede.id}&select=fecha_inicio,fecha_fin,monto_mensual&order=fecha_inicio.asc`, { headers });
  expect(boundaryContracts.status()).toBe(200);
  expect(await boundaryContracts.json()).toEqual([
    { fecha_inicio: '2025-01-01', fecha_fin: '2025-02-14', monto_mensual: 100 },
    { fecha_inicio: '2025-02-15', fecha_fin: '2025-02-28', monto_mensual: 120 },
  ]);
  const dashboardRent = await page.evaluate((id: string) => {
    const sede = S.sedes.find((item) => item.id === id)!;
    return ['2025-01', '2025-02', '2025-03'].map((month) => costoSedeEnMes(sede, month));
  }, boundarySede.id);
  expect(dashboardRent).toEqual([100, 120, 0]);

  await page.getByRole('button', { name: 'Sedes y Alquileres', exact: true }).click();
  await page.getByRole('tab', { name: 'Contratos de Alquiler' }).click();
  const filaContrato = page.locator('table').last().locator('tr').filter({ hasText: 'QA-R2-CTR-FIN' });
  await expect(filaContrato).toContainText('Vigente');
  await page.getByRole('tab', { name: 'Sedes' }).click();
  const filaSede = page.locator('#sed_t tr').filter({ hasText: sede.id });
  await expect(filaSede).toBeVisible();
  expect(amount((await filaSede.locator('td').nth(5).innerText()).trim())).toBe(120);
  await page.getByRole('tab', { name: 'Contratos de Alquiler' }).click();
  const filaHistorica = page.locator('table').last().locator('tr').filter({ hasText: historicId });
  await expect(filaHistorica).toContainText('Finalizado');
  await expect(filaHistorica.getByRole('button', { name: 'Contrato histórico protegido' })).toHaveCount(2);
  await expect(filaHistorica.getByRole('button', { name: 'Contrato histórico protegido' }).first()).toBeDisabled();

  await page.getByText('Caja Chica y Finanzas', { exact: true }).first().click();
  await page.locator('select[data-ch="asCs"]').selectOption(sede.id);
  const month = limaMonth();
  await page.locator('input[data-ch="cajaPeriodo"]').fill(month);
  const filaCaja = page.locator('table').last().locator('tr').filter({ hasText: 'QA R2 conciliación' });
  await expect(filaCaja).toBeVisible();
  expect(amount((await filaCaja.locator('td').nth(5).innerText()).trim())).toBe(120);

  await page.getByText('Dashboard Gerencial', { exact: true }).first().click();
  await page.locator('select[data-ch="setGMm"]').selectOption(month.slice(5, 7));
  await page.locator('select[data-ch="setGMy"]').selectOption(month.slice(0, 4));
  const balance = page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Alquiler', exact: true }) });
  const filaGerencial = balance.locator('tr').filter({ hasText: sede.nombre });
  await expect(filaGerencial).toBeVisible();
  const celdas = filaGerencial.locator('td');
  expect(amount((await celdas.nth(2).innerText()).trim())).toBe(120);
  expect(amount((await celdas.nth(5).innerText()).trim())).toBe(0);
  expect(amount((await celdas.nth(6).innerText()).trim())).toBe(-120);
});
