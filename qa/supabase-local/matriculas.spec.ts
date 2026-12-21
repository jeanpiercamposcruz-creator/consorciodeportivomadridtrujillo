import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

test('persiste matrícula, abonos en dos sedes y reversos auditables al recargar', { tag: '@integracion-local' }, async ({ page, request }) => {
  test.setTimeout(90000);
  const dni = '90123456';
  await page.goto('/');
  await page.locator('#lu').fill(process.env.ERP_USER!);
  await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
  const token = page.waitForResponse((r) => r.url() === supabase + '/auth/v1/token?grant_type=password' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  const respuesta = await token;
  expect(respuesta.status()).toBe(200);
  const { access_token } = await respuesta.json();
  const headers = { apikey, Authorization: 'Bearer ' + access_token };
  const leer = async <T>(ruta: string): Promise<T> => {
    const res = await request.get(supabase + '/rest/v1/' + ruta, { headers });
    expect(res.ok(), ruta).toBe(true);
    return res.json();
  };
  const abrirDirectorio = async () => {
    const heading = page.getByRole('heading', { name: 'Directorio de Alumnos', exact: true });
    if (!(await heading.isVisible())) {
      await page.getByRole('button', { name: 'Directorio de Alumnos', exact: true }).click();
    }
    await expect(heading).toBeVisible();
  };
  const abrirFicha = async () => {
    await abrirDirectorio();
    await page.locator('#dt tr').filter({ hasText: dni }).getByRole('button', { name: 'Abrir', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Ficha / })).toBeVisible();
  };
  const guardar = async (conRecibo: boolean) => {
    // Esperar el POST real de persistencia, además de la confirmación en pantalla.
    const escritura = page.waitForResponse((r) => r.url() === supabase + '/rest/v1/rpc/erp_persistir_lote' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Guardar matrícula', exact: true }).click();
    const res = await escritura;
    expect(res.ok(), await res.text()).toBe(true);
    await expect(page.locator('#toast')).toContainText(/Matrícula (guardada|actualizada)/);
    if (conRecibo) {
      const modal = page.locator('#mod');
      await expect(modal).toBeVisible();
      await modal.locator('button[data-f="cl"]').click();
      await expect(modal).toBeHidden();
    }
    await expect(page.locator('#toast')).toBeHidden();
  };

  await abrirDirectorio();
  await page.getByRole('button', { name: 'Nueva matrícula' }).click();
  await page.locator('[data-f=matPaso][data-i="1"]').click();
  await page.locator('#m_nom').fill('Alumno');
  await page.locator('#m_ape').fill('Sintético');
  await page.locator('#m_dni').fill(dni);
  await page.locator('#m_sex').selectOption('M');
  await page.locator('#m_nac').fill((new Date().getFullYear() - 12) + '-06-15');
  await page.locator('[data-f=matPaso][data-i="2"]').click();
  await page.locator('#m_mod').selectOption('Formativo');
  await page.locator('#m_con').selectOption('Ninguna');
  await page.locator('#m_est').selectOption('Activo');
  await page.locator('#m_dep').selectOption('DEP-LOCAL');
  await page.locator('#m_sed').selectOption('SED-LOCAL-A');
  await page.locator('#m_hor').selectOption('HOR-LOCAL-A');
  await page.locator('[data-f=matPaso][data-i="3"]').click();
  await page.locator('#m_cm').fill('50');
  await page.locator('#m_cmen').fill('90');
  await page.locator('#m_mes').fill('2');
  await page.locator('#m_pag').fill('70');
  await guardar(true);

  const [alumno] = await leer<{ id: string; monto_pagado: number }[]>('alumnos?dni=eq.' + dni);
  expect(alumno.monto_pagado).toBe(70);
  const id = encodeURIComponent(alumno.id);
  const cajaRuta = 'caja_movimientos?detalle=eq.' + id + '&order=registrado_en,id';
  type Movimiento = { id: string; tipo: string; sede_id: string; monto: number; origen: string };
  const [primero] = await leer<Movimiento[]>(cajaRuta);
  expect(primero).toMatchObject({ tipo: 'I', sede_id: 'SED-LOCAL-A', monto: 70 });

  await page.locator('[data-f=matPaso][data-i="2"]').click();
  await page.locator('#m_sed').selectOption('SED-LOCAL-B');
  await page.locator('#m_hor').selectOption('HOR-LOCAL-B');
  await page.locator('[data-f=matPaso][data-i="3"]').click();
  await page.locator('#m_hoy').fill('50');
  await expect(page.locator('#m_pag')).toHaveValue('120');
  await guardar(true);
  const ingresos = await leer<Movimiento[]>(cajaRuta);
  expect(ingresos).toMatchObject([primero, { tipo: 'I', sede_id: 'SED-LOCAL-B', monto: 50 }]);

  const incorrecto = await request.post(supabase + '/rest/v1/caja_movimientos', {
    headers,
    data: {
      id: randomUUID(), fecha: new Date().toISOString().slice(0, 10), sede_id: 'SED-LOCAL-B',
      tipo: 'E', concepto: 'Reversión de pago de matrícula', detalle: alumno.id, monto: 1,
      origen: 'reversion:' + primero.id,
    },
  });
  expect(incorrecto.status()).toBe(400);
  expect(await incorrecto.json()).toMatchObject({
    code: '23514',
    message: expect.stringContaining('misma sede del ingreso original'),
  });

  if (!(await page.locator('#m_pag').isVisible())) await abrirFicha();
  await page.locator('#m_pag').fill('60');
  await guardar(false);

  const caja = await leer<Movimiento[]>(cajaRuta);
  expect(caja.slice(0, 2)).toEqual(ingresos);
  expect(caja.slice(2)).toHaveLength(2);
  expect(caja.slice(2)).toEqual(expect.arrayContaining([
    expect.objectContaining({ tipo: 'E', sede_id: 'SED-LOCAL-B', monto: 50, origen: 'reversion:' + ingresos[1].id }),
    expect.objectContaining({ tipo: 'E', sede_id: 'SED-LOCAL-A', monto: 10, origen: 'reversion:' + primero.id }),
  ]));
  const cuotas = await leer('cronograma_cuotas?alumno_id=eq.' + id + '&order=numero_cuota');
  expect(cuotas).toMatchObject([
    { numero_cuota: 1, monto_abonado: 10, saldo_pendiente: 80, estado: 'Parcial' },
    { numero_cuota: 2, monto_abonado: 0, saldo_pendiente: 90, estado: 'Pendiente' },
  ]);
  const alterar = await request.patch(supabase + '/rest/v1/caja_movimientos?id=eq.' + primero.id, {
    headers, data: { monto: 69 },
  });
  expect(alterar.status()).toBe(400);
  expect((await alterar.json()).code).toBe('23514');
  expect(await leer(cajaRuta)).toEqual(caja);

  const [alumnoActual] = await leer<Record<string, unknown>[]>('alumnos?id=eq.' + id);
  const obsoleto = await request.post(supabase + '/rest/v1/rpc/erp_persistir_lote', {
    headers,
    data: { p_payload: [{
      name: 'alumnos', insert: [], delete: [],
      update: [{
        ...alumnoActual,
        __expected_finanzas: { monto_pagado: 120, costo_matricula: 50, costo_mensualidad: 90, meses: 2 },
        monto_pagado: 120,
      }],
    }] },
  });
  expect(await obsoleto.json()).toMatchObject({
    code: 'PT409',
    message: expect.stringContaining('modificada en otra sesión'),
  });
  expect(obsoleto.status()).toBe(409);
  expect(await leer(cajaRuta)).toEqual(caja);
  expect(await leer('cronograma_cuotas?alumno_id=eq.' + id + '&order=numero_cuota')).toEqual(cuotas);
  expect(await leer('alumnos?id=eq.' + id + '&select=monto_pagado')).toEqual([{ monto_pagado: 60 }]);
  const dniConcurrente = '90123457';
  const crear = (codigo: string) => request.post(supabase + '/rest/v1/alumnos', {
    headers,
    data: {
      id: codigo, nombres: 'Alumno', apellidos: 'Concurrente', dni: dniConcurrente,
      sexo: 'M', fecha_nacimiento: (new Date().getFullYear() - 12) + '-06-15',
      deporte_id: 'DEP-LOCAL', sede_id: 'SED-LOCAL-A', horario_id: 'HOR-LOCAL-A',
      condicion: 'Ninguna', modalidad: 'Formativo', estado: 'Activo',
      costo_matricula: 0, costo_mensualidad: 0, meses: 0, monto_pagado: 0,
      fecha_registro: new Date().toISOString().slice(0, 10),
    },
  });
  const altas = await Promise.all([crear('LOCAL-CON-A'), crear('LOCAL-CON-B')]);
  expect(altas.map((r) => r.status()).sort()).toEqual([201, 409]);
  const rechazada = altas.find((r) => r.status() === 409)!;
  expect(await rechazada.json()).toMatchObject({ code: '23505' });
  expect(await leer('alumnos?dni=eq.' + dniConcurrente + '&select=id')).toHaveLength(1);
  await page.reload();
  await abrirFicha();
  await page.locator('[data-f=matPaso][data-i="3"]').click();
  await expect(page.locator('#m_pag')).toHaveValue('60');
  await page.locator('[data-f=matPaso][data-i="2"]').click();
  await expect(page.locator('#m_sed')).toHaveValue('SED-LOCAL-B');
});
