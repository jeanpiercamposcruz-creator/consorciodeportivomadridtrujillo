import { expect, test } from '@playwright/test';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

test('Horarios: precondición de asistencia en Lima y calendario local', { tag: '@horarios-categorias' }, async ({ page }) => {
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const login = page.waitForResponse((r) => r.url() === supabase + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  expect((await login).status()).toBe(200);
  await page.getByRole('button', { name: 'Horarios y Categorías', exact: true }).waitFor();

  const diagnostico = await page.evaluate(() => {
    const api = (window as unknown as { __ERP_QA_PERSISTENCIA__?: {
      diagnosticarHorarioAsistenciaQA: (horarios?: unknown[]) => {
        fecha: string; dia: number; horarioId: string | null; disponible: boolean;
      };
    } }).__ERP_QA_PERSISTENCIA__;
    if (!api) throw new Error('No se habilitó el diagnóstico local de asistencia.');
    return {
      vacio: api.diagnosticarHorarioAsistenciaQA([]),
      sembrado: api.diagnosticarHorarioAsistenciaQA(),
    };
  });
  expect(diagnostico.vacio.disponible).toBe(false);
  expect(diagnostico.vacio.horarioId).toBeNull();
  expect(diagnostico.sembrado.disponible).toBe(true);
  expect(diagnostico.sembrado.fecha).toBe(diagnostico.vacio.fecha);
  expect(diagnostico.sembrado.dia).toBe(diagnostico.vacio.dia);
  console.log(`Asistencia QA: el fixture vacío reproduce PRECONDICION_QA_HORARIO para ${diagnostico.vacio.fecha}, día Lima ${diagnostico.vacio.dia}; la semilla local sí aporta ${diagnostico.sembrado.horarioId}.`);

  await page.getByText('Horarios y Categorías', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
  const anioLima = Number(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric',
  }).format(new Date()));
  await page.locator('[data-f=horTab][data-i="n"]').click();
  const categorias = await page.locator('#h_c input[type="checkbox"]').evaluateAll((inputs) =>
    inputs.map((input) => Number((input as HTMLInputElement).value))
  );
  expect(categorias).toEqual(Array.from({ length: 13 }, (_, i) => anioLima - 17 + i));
});

test('Horarios: recalcula categorías al cruzar el año civil de Lima sin guardar cambios', { tag: '@horarios-categorias' }, async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    let simulatedNow: string | null = null;
    class ControlledDate extends NativeDate {
      constructor(...args: unknown[]) {
        if (!args.length && simulatedNow) super(simulatedNow);
        else if (!args.length) super();
        else if (args.length === 1) super(args[0] as string);
        else super(...args as [number, number, number?, number?, number?, number?, number?]);
      }
      static now() {
        return simulatedNow ? new NativeDate(simulatedNow).getTime() : NativeDate.now();
      }
    }
    Object.defineProperty(window, 'Date', { value: ControlledDate });
    (window as unknown as { setQaNow: (value: string) => void }).setQaNow = (value) => { simulatedNow = value; };
  });
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const login = page.waitForResponse((r) => r.url() === supabase + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  expect((await login).status()).toBe(200);
  await page.getByRole('button', { name: 'Horarios y Categorías', exact: true }).waitFor();
  await page.getByText('Horarios y Categorías', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();

  const anioInicial = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));
  const categoriasDe = async (anio: number) => {
    await page.locator('[data-f=horTab][data-i="n"]').click();
    await expect(page.locator('#h_c')).toContainText(`CAT-${anio - 17} (${17} años)`);
    await expect(page.locator('#h_c')).toContainText(`CAT-${anio - 5} (${5} años)`);
    expect(await page.locator('#h_c input[type="checkbox"]').evaluateAll((inputs) => inputs.map((input) => Number((input as HTMLInputElement).value))))
      .toEqual(Array.from({ length: 13 }, (_, i) => anio - 17 + i));
  };
  await categoriasDe(anioInicial);

  const cambiarModulo = async () => {
    await page.getByRole('button', { name: 'Sedes y Alquileres', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sedes y Alquileres', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Horarios y Categorías', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
  };
  await page.evaluate((value) => (window as unknown as { setQaNow: (v: string) => void }).setQaNow(value), `${anioInicial}-12-31T23:30:00-05:00`);
  await cambiarModulo();
  await categoriasDe(anioInicial);
  await page.evaluate((value) => (window as unknown as { setQaNow: (v: string) => void }).setQaNow(value), `${anioInicial + 1}-01-01T00:30:00-05:00`);
  await cambiarModulo();
  await categoriasDe(anioInicial + 1);
});

test('Horarios: modifica, desactiva y reactiva un horario manteniendo la asignación', { tag: '@horarios-categorias' }, async ({ page, request }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const login = page.waitForResponse((r) => r.url() === supabase + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const auth = await login;
  expect(auth.status()).toBe(200);
  console.log('Horarios UI: Auth ADM confirmado.');
  const { access_token } = await auth.json();
  const headers = { apikey, Authorization: 'Bearer ' + access_token, Prefer: 'return=representation' };
  const leer = async () => {
    const response = await request.get(supabase + '/rest/v1/horarios?id=eq.ZZ-HOR-EDITABLE&select=hora_inicio,hora_fin,dia_semana,estado', { headers });
    expect(response.ok()).toBe(true);
    const rows = await response.json();
    expect(rows).toHaveLength(1);
    return rows[0] as { hora_inicio: string; hora_fin: string; dia_semana: string; estado: string };
  };
  const original = await leer();
  console.log('Horarios UI: fixture editable leído por REST.');
  try {
    await page.getByText('Horarios y Categorías', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();
    console.log('Horarios UI: módulo abierto.');
    await page.locator('[data-f=horTab][data-i="l"]').click();
    const row = page.locator('tr').filter({ hasText: 'ZZ-HOR-EDITABLE' });
    await row.getByRole('button', { name: 'Modificar' }).click();
    console.log('Horarios UI: editor abierto.');
    const editor = page.locator('[data-hor-edit="ZZ-HOR-EDITABLE"]');
    await editor.locator('[data-ed="inicio"]').fill('17:00');
    await editor.locator('[data-ed="fin"]').fill('18:00');
    const guardado = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await editor.getByRole('button', { name: 'Guardar' }).click();
    const resultadoGuardado = await guardado;
    expect(resultadoGuardado.ok(), await resultadoGuardado.text()).toBe(true);
    expect(await leer()).toMatchObject({ hora_inicio: '17:00', hora_fin: '18:00', dia_semana: original.dia_semana, estado: 'Activo' });

    const actualizada = page.locator('tr').filter({ hasText: 'ZZ-HOR-EDITABLE' });
    const desactivar = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await actualizada.getByRole('button', { name: 'Desactivar' }).click();
    expect((await desactivar).ok()).toBe(true);
    expect(await leer()).toMatchObject({ estado: 'Inactivo' });
    const inactiva = page.locator('tr').filter({ hasText: 'ZZ-HOR-EDITABLE' });
    const activar = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await inactiva.getByRole('button', { name: 'Activar' }).click();
    expect((await activar).ok()).toBe(true);
    expect(await leer()).toMatchObject({ estado: 'Activo' });

    await page.reload();
    await page.getByRole('button', { name: 'Horarios y Categorías', exact: true }).waitFor();
    expect(await leer()).toMatchObject({
      hora_inicio: '17:00', hora_fin: '18:00', dia_semana: original.dia_semana, estado: 'Activo',
    });
    console.log('Horarios: cambios por RPC persisten en REST y se recuperan tras recargar la aplicación.');
  } finally {
    const restore = await request.patch(supabase + '/rest/v1/horarios?id=eq.ZZ-HOR-EDITABLE', {
      headers, data: original,
    });
    expect(restore.ok()).toBe(true);
  }
});

test('Horarios: UI rechaza entrenador solapado al cambiar de disciplina igual que backend', { tag: '@horarios-categorias' }, async ({ page }) => {
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const login = page.waitForResponse((r) => r.url() === supabase + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  expect((await login).status()).toBe(200);
  await page.getByText('Horarios y Categorías', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Horarios y Categorías', exact: true })).toBeVisible();

  const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()));
  await page.locator('[data-f=horTab][data-i="n"]').click();
  await page.locator('#h_s').selectOption('SED-LOCAL-LEGADO');
  await page.locator('#h_d').selectOption('DEP-VOL');
  await page.locator('#h_i').fill('23:40');
  await page.locator('#h_f').fill('23:50');
  await page.locator(`#h_c input[value="${year - 7}"]`).check();
  await page.locator('#h_p input[value="ZZ-PER-REPORTES"]').check();
  await page.locator('.h_dia[value="2"]').check();
  const rpc = page.waitForRequest((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote');
  await page.locator('[data-f="addHor"]').click();
  await expect(page.locator('#toast')).toContainText('ya dicta ZZ-HOR-EDITABLE');
  expect(await Promise.race([rpc.then(() => true), page.waitForTimeout(150).then(() => false)])).toBe(false);
  console.log('Frontend: el cambio a otra disciplina conserva el rechazo de solape del entrenador verificado en PostgreSQL/RPC.');
});
