import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const date = (days: number) => {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const fecha = new Date(hoy + 'T00:00:00Z');
  fecha.setUTCDate(fecha.getUTCDate() + days);
  return fecha.toISOString().slice(0, 10);
};
const randomCode = () => [...randomUUID().replaceAll('-', '').slice(0, 3)].map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');

test('Sedes normaliza estado, protege códigos, aplica vigencias y conserva referencias', { tag: '@sedes-alquileres' }, async ({ page, request }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const login = page.waitForResponse((r) => r.url() === supabase + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const auth = await login;
  expect(auth.status()).toBe(200);
  console.log('Sedes/alquileres: autenticación ADM confirmada');
  const { access_token } = await auth.json();
  const headers = { apikey, Authorization: 'Bearer ' + access_token };
  const leer = async <T>(ruta: string): Promise<T> => {
    const response = await request.get(supabase + '/rest/v1/' + ruta, { headers });
    expect(response.ok(), ruta).toBe(true);
    return response.json();
  };
  const tokenDe = async (email: string) => {
    const response = await request.post(supabase + '/auth/v1/token?grant_type=password', {
      headers: { apikey }, data: { email, password: process.env.ERP_PASSWORD },
    });
    expect(response.status()).toBe(200);
    return (await response.json()).access_token as string;
  };
  let code = randomCode();
  for (let intento = 0; intento < 20; intento++) {
    const existente = await leer<{ id: string }[]>('sedes?codigo_corto=eq.' + code + '&select=id');
    if (!existente.length) break;
    code = randomCode();
  }
  const sedeId = 'SED-' + code;
  let contratoId = '';

  try {
    // Anon, REC y ENT no pueden modificar el catálogo aunque sí lean las sedes públicas.
    const recToken = await tokenDe('rec@integracion.invalid');
    const entToken = await tokenDe('ent@integracion.invalid');
    const intentosRls = [randomCode(), randomCode(), randomCode()];
    const roles = [undefined, recToken, entToken];
    const denegados = await Promise.all(roles.map((token, index) => request.post(supabase + '/rest/v1/sedes', {
      headers: { apikey, ...(token ? { Authorization: 'Bearer ' + token } : {}), Prefer: 'return=representation' },
      data: { id: 'SED-' + intentosRls[index], codigo_corto: intentosRls[index], nombre: 'No autorizado', estado: 'Activo' },
    })));
    expect(denegados.every((response) => !response.ok())).toBe(true);
    const contratosDenegados = await Promise.all(roles.map((token, index) => request.post(supabase + '/rest/v1/contratos_alquiler', {
      headers: { apikey, ...(token ? { Authorization: 'Bearer ' + token } : {}), Prefer: 'return=representation' },
      data: {
        id: 'QA-RLS-CTR-' + index + '-' + randomUUID(), sede_id: 'SED-LOCAL-A',
        fecha_inicio: date(0), fecha_fin: date(10), monto_mensual: 1, vigente: false,
      },
    })));
    expect(contratosDenegados.every((response) => !response.ok())).toBe(true);

    // Dos cuentas ADM envían simultáneamente el mismo código por la RPC que usa la UI.
    const adm2 = await tokenDe(process.env.ERP_SECOND_ADM!);
    const codigoConcurrente = randomCode();
    const payloadAdm = (sufijo: string) => [{ name: 'sedes', insert: [{
      id: 'QA-ADM-' + sufijo + '-' + randomUUID(), nombre: 'Alta ADM ' + sufijo, codigo_corto: codigoConcurrente,
      estado: 'Activo', costo_mensual: 0,
    }], update: [], delete: [] }];
    const concurrentes = await Promise.all([
      request.post(supabase + '/rest/v1/rpc/erp_persistir_lote', { headers, data: { p_payload: payloadAdm('1') } }),
      request.post(supabase + '/rest/v1/rpc/erp_persistir_lote', { headers: { apikey, Authorization: 'Bearer ' + adm2 }, data: { p_payload: payloadAdm('2') } }),
    ]);
    expect(concurrentes.filter((response) => response.ok())).toHaveLength(1);
    expect(await concurrentes.find((response) => !response.ok())!.json()).toMatchObject({ code: '23505' });
    expect(await leer('sedes?codigo_corto=eq.' + codigoConcurrente + '&select=id')).toHaveLength(1);
    await request.delete(supabase + '/rest/v1/sedes?codigo_corto=eq.' + codigoConcurrente, { headers });
    console.log('Sedes/alquileres: RLS y concurrencia ADM confirmadas');

    await page.getByRole('button', { name: 'Sedes y Alquileres', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Datos de la sede' })).toBeVisible();
    await page.locator('#s_n').fill('Sede QA de alquileres');
    await page.locator('#s_c').fill(code);
    await page.locator('#s_m').fill('20');
    let escritura = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Guardar sede', exact: true }).click();
    expect((await escritura).ok()).toBe(true);
    console.log('Sedes/alquileres: sede sintética guardada');

    let fila = page.locator('#sed_t tr').filter({ hasText: sedeId });
    await expect(fila).toContainText('Activa');
    const [sedeCreada] = await leer<{ id: string; codigo_corto: string; estado: string }[]>(
      'sedes?id=eq.' + encodeURIComponent(sedeId) + '&select=id,codigo_corto,estado',
    );
    expect(sedeCreada).toMatchObject({ id: sedeId, codigo_corto: code, estado: 'Activo' });

    // El formulario bloquea duplicados locales; la prueba SQL cubre dos escritores simultáneos.
    await page.locator('#s_n').fill('Duplicado visual');
    await page.locator('#s_c').fill(code.toLowerCase());
    await page.getByRole('button', { name: 'Guardar sede', exact: true }).click();
    await expect(page.locator('#toast')).toContainText('Ese código ya existe');
    await expect(page.locator('#sed_t tr').filter({ hasText: 'Duplicado visual' })).toHaveCount(0);

    fila = page.locator('#sed_t tr').filter({ hasText: sedeId });
    await fila.getByRole('button', { name: 'Desactivar' }).click();
    await expect(page.locator('#toast')).toContainText('Sede desactivada');
    const [inactiva] = await leer<{ estado: string }[]>('sedes?id=eq.' + encodeURIComponent(sedeId) + '&select=estado');
    expect(inactiva.estado).toBe('Inactivo');
    fila = page.locator('#sed_t tr').filter({ hasText: sedeId });
    await expect(fila).toContainText('Inactiva');

    await fila.getByRole('button', { name: 'Activar' }).click();
    await expect(page.locator('#toast')).toContainText('Sede activada');
    const [activa] = await leer<{ estado: string }[]>('sedes?id=eq.' + encodeURIComponent(sedeId) + '&select=estado');
    expect(activa.estado).toBe('Activo');

    await page.getByRole('tab', { name: 'Sedes' }).click();
    fila = page.locator('#sed_t tr').filter({ hasText: sedeId });
    await fila.getByRole('button', { name: 'Modificar' }).click();
    await expect(page.locator('#s_m')).toHaveValue('20');
    await expect(page.locator('#s_m')).toBeEnabled();
    console.log('Sedes/alquileres: costo legacy revisado antes del contrato');

    const fechaActualInicio = date(-5);
    const fechaActualFin = date(2);
    await page.getByRole('tab', { name: 'Contratos de Alquiler' }).click();
    await page.locator('#c_s').selectOption(sedeId);
    await page.locator('#c_i').fill(fechaActualInicio);
    await page.locator('#c_f').fill(fechaActualFin);
    await page.locator('#c_m').fill('100');
    escritura = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
    expect((await escritura).ok()).toBe(true);
    console.log('Sedes/alquileres: contrato actual guardado');

    const fechaInicio = date(5);
    const fechaFin = date(25);
    const fechaInvalida = await request.post(supabase + '/rest/v1/contratos_alquiler', {
      headers: { ...headers, Prefer: 'return=representation' },
      data: { id: 'QA-CTR-' + randomUUID(), sede_id: sedeId, fecha_inicio: fechaInicio, fecha_fin: fechaInicio, monto_mensual: 100, vigente: true },
    });
    expect(fechaInvalida.status()).toBe(400);
    expect(await fechaInvalida.json()).toMatchObject({ code: '23514' });

    await page.getByRole('tab', { name: 'Contratos de Alquiler' }).click();
    await page.locator('#c_s').selectOption(sedeId);
    await page.locator('#c_i').fill(fechaInicio);
    await page.locator('#c_f').fill(fechaFin);
    await page.locator('#c_m').fill('120');
    escritura = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Guardar contrato', exact: true }).click();
    expect((await escritura).ok()).toBe(true);
    console.log('Sedes/alquileres: contrato futuro programado');
    await expect(page.locator('tr').filter({ hasText: 'Programado' }).last()).toContainText('Programado');

    const [contrato] = await leer<{ id: string }[]>('contratos_alquiler?sede_id=eq.' + encodeURIComponent(sedeId) + '&select=id');
    contratoId = contrato.id;
    const contratosVigentes = await leer<Array<{ fecha_inicio: string; vigente: boolean }>>('contratos_alquiler?sede_id=eq.' + encodeURIComponent(sedeId) + '&select=fecha_inicio,vigente&order=fecha_inicio.asc');
    expect(contratosVigentes).toEqual([
      { fecha_inicio: fechaActualInicio, vigente: true },
      { fecha_inicio: fechaInicio, vigente: true },
    ]);
    console.log('Sedes/alquileres: REST confirma vigencia actual y futura');
    const solapado = await request.post(supabase + '/rest/v1/contratos_alquiler', {
      headers: { ...headers, Prefer: 'return=representation' },
      data: {
        id: 'QA-CTR-' + randomUUID(), sede_id: sedeId,
        fecha_inicio: date(10), fecha_fin: date(20), monto_mensual: 130, vigente: true,
      },
    });
    expect([400, 409]).toContain(solapado.status());
    expect(await solapado.json()).toMatchObject({ code: '23P01' });
    console.log('Sedes/alquileres: rechazo de solapamiento confirmado');

    const borrarSedeReferenciada = await request.delete(supabase + '/rest/v1/sedes?id=eq.SED-LOCAL-LEGADO', { headers, timeout: 15_000 });
    expect(borrarSedeReferenciada.status()).toBe(409);
    expect(await borrarSedeReferenciada.json()).toMatchObject({ code: '23503' });
    console.log('Sedes/alquileres: REST confirma protección referencial de sede');
    await page.getByRole('tab', { name: 'Sedes' }).click();
    const legacyRow = page.locator('#sed_t tr').filter({ hasText: 'SED-LOCAL-LEGADO' });
    await legacyRow.locator('button[data-f=delSede]').click();
    await expect(page.locator('#toast')).toContainText('No se puede eliminar:');
    console.log('Sedes/alquileres: UI confirma protección referencial de sede');
    const [ventas, caja, alumnos, horarios] = await Promise.all([
      leer<{ id: string }[]>('kits_ventas?sede_id=eq.SED-LOCAL-LEGADO&select=id'),
      leer<{ id: string }[]>('caja_movimientos?sede_id=eq.SED-LOCAL-LEGADO&select=id'),
      leer<{ id: string }[]>('alumnos?sede_id=eq.SED-LOCAL-LEGADO&select=id'),
      leer<{ id: string }[]>('horarios?sede_id=eq.SED-LOCAL-LEGADO&select=id'),
    ]);
    expect(ventas.length).toBeGreaterThan(0);
    expect(caja.length).toBeGreaterThan(0);
    expect(alumnos.length).toBeGreaterThan(0);
    expect(horarios.length).toBeGreaterThan(0);
  } finally {
    if (contratoId) await request.delete(supabase + '/rest/v1/contratos_alquiler?sede_id=eq.' + encodeURIComponent(sedeId), { headers });
    await request.delete(supabase + '/rest/v1/sedes?id=eq.' + encodeURIComponent(sedeId), { headers });
  }
});
