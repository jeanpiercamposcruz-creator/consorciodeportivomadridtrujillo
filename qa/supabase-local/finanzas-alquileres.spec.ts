import { expect, test } from '@playwright/test';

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

  await page.getByRole('button', { name: 'Sedes y Alquileres', exact: true }).click();
  await page.getByRole('tab', { name: 'Contratos de Alquiler' }).click();
  const filaContrato = page.locator('table').last().locator('tr').filter({ hasText: 'QA-R2-CTR-FIN' });
  await expect(filaContrato).toContainText('Vigente');
  await page.getByRole('tab', { name: 'Sedes' }).click();
  const filaSede = page.locator('#sed_t tr').filter({ hasText: sede.id });
  await expect(filaSede).toBeVisible();
  expect(amount((await filaSede.locator('td').nth(5).innerText()).trim())).toBe(120);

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
