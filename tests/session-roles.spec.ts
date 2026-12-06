import { test, expect, type Page } from '@playwright/test';

const url = process.env.ERP_URL;

async function simularSesion(page: Page, rol: string, fallos: { perfil?: number; lote?: number } = {}) {
  const intentos = { perfil: 0, lote: 0 };
  const userId = rol === 'ADM'
    ? '00000000-0000-4000-8000-000000000001'
    : '00000000-0000-4000-8000-000000000099';
  await page.route('**/auth/v1/token*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'qa-access-token',
        refresh_token: 'qa-refresh-token',
        token_type: 'bearer',
        expires_in: 3600,
        user: { id: userId, email: rol.toLowerCase() + '@qa.invalid' },
      }),
    });
  });
  await page.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 204, body: '' }));
  await page.route('**/rest/v1/**', async (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.pathname.endsWith('/perfiles')) {
      if (++intentos.perfil <= (fallos.perfil ?? 0)) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST002' }) });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ rol }]),
      });
    }
    if (requestUrl.pathname.endsWith('/rpc/erp_obtener_lote')) {
      if (++intentos.lote <= (fallos.lote ?? 0)) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST002' }) });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          centros_costo: [], sedes: [], deportes: [], contratos_alquiler: [],
          personal: [], personal_sedes: [], personal_certificaciones: [],
          horarios: [], horario_profesores: [], alumnos: [], cronograma_cuotas: [],
          asistencias: [], kits_ventas: [], caja_movimientos: [], ajustes: [{ id: 1 }],
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });

  await page.goto(url!, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#lu')).toBeVisible();
  await page.locator('#lu').fill(rol.toLowerCase() + '@qa.invalid');
  await page.locator('#lp').fill('qa-only-password');
  await page.getByRole('button', { name: /Iniciar sesión/i }).click();
  return intentos;
}

test.describe('Acceso exclusivo de administradores', () => {
  test.skip(!url, 'Requiere ERP_URL; CI lo apunta al servidor local QA.');

  test('ADM entra y conserva los módulos administrativos', async ({ page }) => {
    await simularSesion(page, 'ADM');
    await expect(page.getByRole('button', { name: 'Sedes y Alquileres', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dashboard Gerencial', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Toma de Asistencias', exact: true })).toBeVisible();
  });

  test('recupera un 503 transitorio en perfil y lectura inicial sin reintentar escrituras', async ({ page }) => {
    const intentos = await simularSesion(page, 'ADM', { perfil: 1, lote: 1 });
    await expect(page.getByText('Alumnos activos')).toBeVisible();
    expect(intentos.perfil).toBe(2);
    expect(intentos.lote).toBe(2);
  });

  test('limpia la sesión si falla definitivamente la lectura inicial', async ({ page }) => {
    const intentos = await simularSesion(page, 'ADM', { lote: 2 });
    await expect(page.locator('#toast')).toContainText('No se pudo cargar la información del ERP');
    await expect(page.locator('#lu')).toBeVisible();
    expect(intentos.lote).toBe(2);
    expect(await page.evaluate(() => sessionStorage.getItem('cdmt_rt'))).toBeNull();
  });

  test('serializa el sondeo, aplica espera tras fallar y se pausa con la pestaña oculta', async ({ page }) => {
    await page.clock.install();
    await simularSesion(page, 'ADM');
    await expect(page.getByText('Alumnos activos')).toBeVisible();

    await page.evaluate(() => {
      const app = window as unknown as Window & {
        programarSondeo: (leer: () => Promise<void>, intervalo: number) => () => Promise<void>;
        pruebaSondeo: { intentos: number; inicio: () => Promise<void>; fallar: () => void };
      };
      const prueba = {
        intentos: 0,
        inicio: async () => {},
        fallar: () => {},
      };
      prueba.inicio = app.programarSondeo(async () => {
        if (++prueba.intentos === 1) {
          await new Promise<void>((_, reject) => {
            prueba.fallar = () => reject(new Error('HTTP 521'));
          });
        }
      }, 1000);
      app.pruebaSondeo = prueba;
      void prueba.inicio();
    });
    const contar = () => page.evaluate(() =>
      (window as unknown as { pruebaSondeo: { intentos: number } }).pruebaSondeo.intentos);
    await page.clock.runFor(3000);
    expect(await contar()).toBe(1);
    await page.evaluate(() =>
      (window as unknown as { pruebaSondeo: { fallar: () => void } }).pruebaSondeo.fallar());
    await page.clock.runFor(1250);
    expect(await contar()).toBe(1);
    await page.clock.runFor(1100);
    expect(await contar()).toBe(2);
    await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, value: true }));
    await page.clock.runFor(2200);
    expect(await contar()).toBe(2);
    await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, value: false }));
    await page.clock.runFor(1100);
    expect(await contar()).toBe(3);
  });

  for (const rol of ['REC', 'ENT', 'INVITADO']) {
    test(`rechaza el rol ${rol} aunque Auth emita un token válido`, async ({ page }) => {
      await simularSesion(page, rol);
      await expect(page.locator('#toast')).toContainText('no tiene permiso para entrar');
      await expect(page.locator('#lu')).toBeVisible();
    });
  }
});
