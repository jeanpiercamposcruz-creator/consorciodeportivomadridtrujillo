import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const rest = supabase + '/rest/v1/';
const tag = { tag: '@personal-planillas' };
const codigoError = async (res: { json: () => Promise<unknown>; text: () => Promise<string> }) => {
  const body = await res.json().catch(async () => ({ message: await res.text() }));
  return typeof body === 'object' && body !== null && 'code' in body
    ? String((body as { code: unknown }).code)
    : 'sin-SQLSTATE';
};
const fechaCivilLima = (fecha: Date) => {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(fecha).map(({ type, value }) => [type, value]));
  return `${partes.year}-${partes.month}-${partes.day}`;
};

async function autenticar(request: APIRequestContext, email = process.env.ERP_USER!) {
  const res = await request.post(supabase + '/auth/v1/token?grant_type=password', {
    headers: { apikey }, data: { email, password: process.env.ERP_PASSWORD },
  });
  expect(res.status(), await res.text()).toBe(200);
  const { access_token } = await res.json();
  return { apikey, Authorization: 'Bearer ' + access_token };
}

test('Personal autoriza solo ADM por Auth, REST y RPC y serializa duplicados entre administradores', tag, async ({ request }) => {
  const id = 'QA-PP-AUTH-' + randomUUID();
  const rpcId = id + '-RPC';
  const duplicateId = id + '-RACE';
  const datos = (rowId: string, nombres: string) => ({
    id: rowId, nombres, rol: 'ENT', activo: 1, precio_hora: 20,
    sueldo_fijo: 0, tipo_contrato: 'Por horas', fecha_inicio: '2023-01-01',
  });
  const headersAdm = await autenticar(request);
  const headersSegundoAdm = await autenticar(request, process.env.ERP_SECOND_ADM!);
  const table = (rowId: string) => rest + 'personal?id=eq.' + encodeURIComponent(rowId);
  try {
    const alta = await request.post(rest + 'personal', { headers: headersAdm, data: datos(id, 'QA ADM REST') });
    expect(alta.status(), await alta.text()).toBe(201);
    const lecturaOtroAdm = await request.get(table(id) + '&select=id,nombres,version', { headers: headersSegundoAdm });
    expect(lecturaOtroAdm.status()).toBe(200);
    expect(await lecturaOtroAdm.json()).toEqual([expect.objectContaining({ id, nombres: 'QA ADM REST', version: 1 })]);

    const rpc = await request.post(rest + 'rpc/erp_persistir_lote', {
      headers: headersAdm,
      data: { p_payload: [{ name: 'personal', insert: [datos(rpcId, 'QA ADM RPC')], update: [], delete: [] }] },
    });
    expect([200, 204]).toContain(rpc.status());
    const rpcRead = await request.get(table(rpcId) + '&select=id,nombres,version', { headers: headersSegundoAdm });
    expect(await rpcRead.json()).toEqual([expect.objectContaining({ id: rpcId, nombres: 'QA ADM RPC', version: 1 })]);

    const duplicate = await Promise.all([
      request.post(rest + 'personal', { headers: headersAdm, data: datos(duplicateId, 'QA ADM A') }),
      request.post(rest + 'personal', { headers: headersSegundoAdm, data: datos(duplicateId, 'QA ADM B') }),
    ]);
    expect(duplicate.map((res) => res.status()).sort()).toEqual([201, 409]);
    expect(await codigoError(duplicate.find((res) => res.status() === 409)!)).toBe('23505');
    const winner = await request.get(table(duplicateId) + '&select=id,nombres', { headers: headersAdm });
    expect(winner.status()).toBe(200);
    expect(await winner.json()).toHaveLength(1);

    for (const [rol, headers] of [
      ['REC', await autenticar(request, 'rec@integracion.invalid')],
      ['ENT', await autenticar(request, 'ent@integracion.invalid')],
    ] as const) {
      const personal = await request.get(table(id) + '&select=id', { headers });
      expect(personal.status(), rol).toBe(200);
      expect(await personal.json(), rol).toEqual([]);
      const directo = await request.post(rest + 'personal', { headers, data: datos(id + '-' + rol, 'No autorizado') });
      expect([400, 401, 403], rol).toContain(directo.status());
      expect(await codigoError(directo), rol).toBe('42501');
      const writeRpc = await request.post(rest + 'rpc/erp_persistir_lote', {
        headers, data: { p_payload: [{ name: 'personal', insert: [datos(id + '-RPC-' + rol, 'No autorizado')], update: [], delete: [] }] },
      });
      expect([400, 401, 403], rol).toContain(writeRpc.status());
      expect(await codigoError(writeRpc), rol).toBe('42501');
      const readRpc = await request.post(rest + 'rpc/erp_obtener_lote', { headers, data: {} });
      expect([400, 401, 403], rol).toContain(readRpc.status());
      expect(await codigoError(readRpc), rol).toBe('42501');
    }
  } finally {
    for (const rowId of [id, rpcId, duplicateId, id + '-REC', id + '-ENT', id + '-RPC-REC', id + '-RPC-ENT']) {
      const removed = await request.delete(table(rowId), { headers: headersAdm });
      expect([200, 204], rowId).toContain(removed.status());
      const residue = await request.get(table(rowId) + '&select=id', { headers: headersAdm });
      expect(residue.status(), rowId).toBe(200);
      expect(await residue.json(), rowId).toEqual([]);
    }
  }
});

test('Personal rechaza un snapshot desactualizado entre dos sesiones ADM', tag, async ({ request }) => {
  const headersA = await autenticar(request);
  const headersB = await autenticar(request, process.env.ERP_SECOND_ADM!);
  const id = 'QA-PP-VERSION-' + randomUUID();
  const datos = { id, nombres: 'QA versión inicial', rol: 'ENT', activo: 1, precio_hora: 20, sueldo_fijo: 0, tipo_contrato: 'Por horas', fecha_inicio: '2023-01-01' };
  const alta = await request.post(rest + 'personal', { headers: headersA, data: datos });
  expect(alta.status(), await alta.text()).toBe(201);
  try {
    const path = rest + 'personal?id=eq.' + encodeURIComponent(id) + '&select=*';
    const [snapshotA, snapshotB] = await Promise.all([
      request.get(path, { headers: headersA }).then((r) => r.json()),
      request.get(path, { headers: headersB }).then((r) => r.json()),
    ]);
    expect(snapshotA[0].version).toBe(1);
    const restSinVersion = await request.patch(path, { headers: headersA, data: { precio_hora: 25 } });
    expect([400, 409]).toContain(restSinVersion.status());
    expect(await codigoError(restSinVersion)).toBe('PT409');
    const sinVersion = Object.fromEntries(Object.entries(snapshotA[0]).filter(([key]) => key !== 'version'));
    const rpcSinVersion = await request.post(rest + 'rpc/erp_persistir_lote', {
      headers: headersA,
      data: { p_payload: [{ name: 'personal', insert: [], update: [{ ...sinVersion, precio_hora: 26 }], delete: [] }] },
    });
    expect([400, 409]).toContain(rpcSinVersion.status());
    expect(await codigoError(rpcSinVersion)).toBe('PT409');
    const saved = await request.post(rest + 'rpc/erp_persistir_lote', {
      headers: headersA,
      data: { p_payload: [{ name: 'personal', insert: [], update: [{ ...snapshotA[0], precio_hora: 40, version: 2 }], delete: [] }] },
    });
    expect([200, 204]).toContain(saved.status());
    const stale = await request.post(rest + 'rpc/erp_persistir_lote', {
      headers: headersB,
      data: { p_payload: [{ name: 'personal', insert: [], update: [{ ...snapshotB[0], nombres: 'Sobrescrito desde sesión antigua' }], delete: [] }] },
    });
    expect([400, 409]).toContain(stale.status());
    expect(await codigoError(stale)).toBe('PT409');
    const final = await request.get(path, { headers: headersA });
    expect(await final.json()).toEqual([expect.objectContaining({ id, nombres: 'QA versión inicial', precio_hora: 40, version: 2 })]);
  } finally {
    const removed = await request.delete(rest + 'personal?id=eq.' + encodeURIComponent(id), { headers: headersA });
    expect([200, 204]).toContain(removed.status());
    const residue = await request.get(rest + 'personal?id=eq.' + encodeURIComponent(id) + '&select=id', { headers: headersA });
    expect(residue.status()).toBe(200);
    expect(await residue.json()).toEqual([]);
  }
});

test('Vigencias tarifarias bloquean parámetros ausentes y restringen REST/RPC a ADM', tag, async ({ request }) => {
  const id = 'QA-PP-TARIFA-' + randomUUID();
  const hoy = fechaCivilLima(new Date());
  const headersAdm = await autenticar(request);
  const headersRec = await autenticar(request, 'rec@integracion.invalid');
  const path = rest + 'personal?id=eq.' + encodeURIComponent(id);
  const alta = await request.post(rest + 'personal', {
    headers: headersAdm,
    data: { id, nombres: 'QA Vigencia Tarifaria', rol: 'ENT', activo: 0, precio_hora: 0, sueldo_fijo: null, tipo_contrato: 'Por horas', fecha_inicio: hoy },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  try {
    const sinConfigurar = await request.post(rest + 'rpc/erp_exigir_vigencia_tarifaria_personal', {
      headers: headersAdm, data: { p_personal_id: id, p_fecha_servicio: hoy },
    });
    expect([400, 409, 422]).toContain(sinConfigurar.status());
    expect(await codigoError(sinConfigurar)).toBe('PT422');

    const configRec = await request.post(rest + 'rpc/erp_registrar_vigencia_tarifaria_personal', {
      headers: headersRec,
      data: { p_personal_id: id, p_modalidad: 'POR_HORAS', p_vigente_desde: hoy, p_moneda: 'PEN', p_tarifa_hora: 25 },
    });
    expect([400, 401, 403]).toContain(configRec.status());
    expect(await codigoError(configRec)).toBe('42501');

    const accesoTabla = await request.get(rest + 'personal_vigencias_tarifarias?select=*', { headers: headersAdm });
    expect([400, 404, 406]).toContain(accesoTabla.status());
  } finally {
    const removed = await request.delete(path, { headers: headersAdm });
    expect([200, 204]).toContain(removed.status());
    const residue = await request.get(path + '&select=id', { headers: headersAdm });
    expect(await residue.json()).toEqual([]);
  }
});

test('Borradores, cálculo y emisión de planilla exigen ADM por RPC', tag, async ({ request }) => {
  const headersAdm = await autenticar(request);
  const headersRec = await autenticar(request, 'rec@integracion.invalid');
  const headersEnt = await autenticar(request, 'ent@integracion.invalid');
  const id = randomUUID();
  const periodo = fechaCivilLima(new Date()).slice(0, 7) + '-01';
  const operaciones = [
    ['erp_crear_borrador_planilla', { p_personal_id: 'QA-PP-NO-EXISTE', p_periodo: periodo, p_parametros: {} }],
    ['erp_actualizar_borrador_planilla', { p_planilla_id: id, p_parametros: {} }],
    ['erp_calcular_borrador_planilla', { p_planilla_id: id }],
    ['erp_emitir_planilla', { p_planilla_id: id }],
    ['erp_pagar_planilla', { p_planilla_id: id, p_operacion_id: id, p_monto: 1, p_fecha: periodo, p_sede_caja_id: 'SED-LOCAL-A', p_referencia: 'QA' }],
    ['erp_revertir_pago_planilla', { p_pago_id: id, p_operacion_id: id, p_fecha: periodo, p_motivo: 'QA', p_referencia_recuperacion: 'QA-RECUPERACION' }],
    ['erp_anular_planilla', { p_planilla_id: id, p_fecha_contable: periodo, p_motivo: 'QA' }],
  ] as const;
  for (const [rpc, data] of operaciones) {
    for (const [rol, headers] of [['REC', headersRec], ['ENT', headersEnt]] as const) {
      const denied = await request.post(rest + 'rpc/' + rpc, { headers, data });
      expect([400, 401, 403], `${rol} ${rpc}`).toContain(denied.status());
      expect(await codigoError(denied), `${rol} ${rpc}`).toBe('42501');
    }
    const allowedToReachValidation = await request.post(rest + 'rpc/' + rpc, { headers: headersAdm, data });
    expect(await codigoError(allowedToReachValidation), rpc).not.toBe('42501');
  }
});

test('Dashboard de planillas separa devengo, efectivo y saldo y protege salarios por rol', tag, async ({ request }) => {
  const headersAdm = await autenticar(request);
  const headersRec = await autenticar(request, 'rec@integracion.invalid');
  const headersEnt = await autenticar(request, 'ent@integracion.invalid');
  const periodo = fechaCivilLima(new Date()).slice(0, 7) + '-01';
  const consulta = (headers: Record<string, string>, p_mes = periodo) => request.post(rest + 'rpc/erp_dashboard_planillas', {
    headers, data: { p_mes },
  });
  const res = await consulta(headersAdm);
  expect(res.status(), await res.text()).toBe(200);
  const datos = await res.json();
  expect(datos).toEqual(expect.objectContaining({
    periodo, devengo: expect.anything(), efectivo_egresos: expect.anything(),
    efectivo_recuperaciones: expect.anything(), saldo_periodo: expect.anything(),
    planillas: expect.any(Array), movimientos: expect.any(Array),
  }));
  const fueraDeCorte = await consulta(headersAdm, fechaCivilLima(new Date()));
  expect([400, 409]).toContain(fueraDeCorte.status());
  expect(await codigoError(fueraDeCorte)).toBe('23514');
  for (const [rol, headers] of [['REC', headersRec], ['ENT', headersEnt]] as const) {
    const denied = await consulta(headers);
    expect([400, 401, 403], rol).toContain(denied.status());
    expect(await codigoError(denied), rol).toBe('42501');
  }
  const anon = await request.post(rest + 'rpc/erp_dashboard_planillas', {
    headers: { apikey, Authorization: 'Bearer ' + apikey }, data: { p_mes: periodo },
  });
  expect([400, 401, 403]).toContain(anon.status());
});

test('Dashboard gerencial exige ADM por Auth, RLS, REST y RPC y deja limpio el fixture', { tag: '@dashboard-gerencial' }, async ({ request }) => {
  const headersAdm = await autenticar(request);
  const headersRec = await autenticar(request, 'rec@integracion.invalid');
  const headersEnt = await autenticar(request, 'ent@integracion.invalid');
  const periodo = fechaCivilLima(new Date()).slice(0, 7) + '-01';
  const rowId = 'QA-GER-AUTH-' + randomUUID();
  const path = rest + 'personal?id=eq.' + encodeURIComponent(rowId);
  const datos = {
    id: rowId, nombres: 'QA Seguridad Dashboard', dni: String(Math.floor(10000000 + Math.random() * 89999999)),
    rol: 'ENT', activo: 1, precio_hora: 20, sueldo_fijo: 0,
    tipo_contrato: 'Por horas', fecha_inicio: '2023-01-01',
  };
  const alta = await request.post(rest + 'personal', { headers: headersAdm, data: datos });
  expect(alta.status(), await alta.text()).toBe(201);
  try {
    const admLectura = await request.get(path + '&select=id,nombres', { headers: headersAdm });
    expect(admLectura.status()).toBe(200);
    expect(await admLectura.json()).toEqual([{ id: rowId, nombres: 'QA Seguridad Dashboard' }]);

    const reporteAdm = await request.post(rest + 'rpc/erp_dashboard_planillas', {
      headers: headersAdm, data: { p_mes: periodo },
    });
    expect(reporteAdm.status(), await reporteAdm.text()).toBe(200);
    expect(await reporteAdm.json()).toEqual(expect.objectContaining({
      periodo, devengo_sedes: expect.any(Array), asistencias_formalizadas: expect.any(Array),
    }));

    for (const [rol, headers] of [['REC', headersRec], ['ENT', headersEnt]] as const) {
      const lectura = await request.get(path + '&select=id', { headers });
      expect(lectura.status(), rol).toBe(200);
      expect(await lectura.json(), rol).toEqual([]);
      const escrituraRest = await request.post(rest + 'personal', {
        headers, data: { ...datos, id: rowId + '-' + rol, nombres: 'No autorizado' },
      });
      expect([400, 401, 403], rol).toContain(escrituraRest.status());
      expect(await codigoError(escrituraRest), rol).toBe('42501');
      const dashboardRpc = await request.post(rest + 'rpc/erp_dashboard_planillas', {
        headers, data: { p_mes: periodo },
      });
      expect([400, 401, 403], rol).toContain(dashboardRpc.status());
      expect(await codigoError(dashboardRpc), rol).toBe('42501');
    }

    const anon = await request.post(rest + 'rpc/erp_dashboard_planillas', {
      headers: { apikey, Authorization: 'Bearer ' + apikey }, data: { p_mes: periodo },
    });
    expect([400, 401, 403]).toContain(anon.status());
    const invalidMonth = await request.post(rest + 'rpc/erp_dashboard_planillas', {
      headers: headersAdm, data: { p_mes: periodo.slice(0, 8) + '02' },
    });
    expect([400, 409, 422]).toContain(invalidMonth.status());
    expect(await codigoError(invalidMonth)).toBe('23514');
  } finally {
    const removed = await request.delete(path, { headers: headersAdm });
    expect([200, 204]).toContain(removed.status());
    const residue = await request.get(path + '&select=id', { headers: headersAdm });
    expect(residue.status()).toBe(200);
    expect(await residue.json()).toEqual([]);
  }
});

test('Una edición hecha durante el guardado sigue pendiente y se persiste después', tag, async ({ page, request }) => {
  const headers = await autenticar(request);
  const id = 'QA-PP-UI-RACE-' + randomUUID();
  const personPath = rest + 'personal?id=eq.' + encodeURIComponent(id);
  const dni = String(Math.floor(10000000 + Math.random() * 89999999));
  const seed = {
    id, nombres: 'QA Personal Inicial', dni, rol: 'ENT', activo: 1,
    precio_hora: 20, sueldo_fijo: 0, tipo_contrato: 'Por horas',
    fecha_inicio: '2023-01-01', jornada: 'Por horas', version: 1,
  };
  const created = await request.post(rest + 'personal', { headers, data: seed });
  expect(created.status(), await created.text()).toBe(201);

  let liberarPrimera!: () => void;
  let liberarSegunda!: () => void;
  let avisarPrimera!: () => void;
  let avisarSegunda!: () => void;
  const primeraIniciada = new Promise<void>((resolve) => { avisarPrimera = resolve; });
  const segundaIniciada = new Promise<void>((resolve) => { avisarSegunda = resolve; });
  const compuerta = new Promise<void>((resolve) => { liberarPrimera = resolve; });
  const compuertaSegunda = new Promise<void>((resolve) => { liberarSegunda = resolve; });
  const payloads: Array<{ update?: Array<Record<string, unknown>> }> = [];
  await page.route('**/rest/v1/rpc/erp_persistir_lote', async (route) => {
    const body = route.request().postDataJSON() as { p_payload?: Array<{ name: string; update?: Array<Record<string, unknown>> }> };
    const personal = body.p_payload?.find((item) => item.name === 'personal');
    const update = personal?.update?.find((item) => item.id === id);
    if (update) payloads.push({ update: [update] });
    if (payloads.length === 1) { avisarPrimera(); await compuerta; }
    if (payloads.length === 2) { avisarSegunda(); await compuertaSegunda; }
    await route.continue();
  });

  try {
    await page.goto(process.env.ERP_URL!, { waitUntil: 'domcontentloaded' });
    console.log('UI carrera personal: formulario de login abierto');
    await page.locator('#lu').fill(process.env.ERP_USER!);
    await page.locator('#lp').fill(process.env.ERP_PASSWORD!);
    await page.getByRole('button', { name: /Iniciar sesión/i }).click();
    console.log('UI carrera personal: login enviado');
    await page.getByRole('button', { name: 'Personal y Planillas', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: id });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Modificar', exact: true }).click();
    console.log('UI carrera personal: registro editado');

    await page.locator('#p_t').fill('999888777');
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
    await primeraIniciada;
    console.log('UI carrera personal: primer RPC detenido');
    await page.getByRole('row').filter({ hasText: id }).getByRole('button', { name: 'Modificar', exact: true }).click();
    await page.locator('#p_n').fill('QA Edición Durante Guardado');
    await page.getByRole('button', { name: 'Guardar cambios', exact: true }).click();
    console.log('UI carrera personal: segunda edición en cola');
    await expect(page.locator('#toast')).not.toHaveText('Personal actualizado');

    liberarPrimera();
    await segundaIniciada;
    console.log('UI carrera personal: segundo RPC detenido');
    await expect(page.locator('#toast')).not.toHaveText('Personal actualizado');
    liberarSegunda();
    await expect(page.locator('#toast')).toHaveText('Personal actualizado');
    console.log('UI carrera personal: ambos guardados confirmados');
    await expect.poll(async () => {
      const response = await request.get(personPath + '&select=nombres,telefono,version', { headers });
      expect(response.status()).toBe(200);
      return response.json();
    }).toEqual([expect.objectContaining({ nombres: 'QA Edición Durante Guardado', telefono: '999888777', version: 3 })]);

    expect(payloads).toHaveLength(2);
    expect(payloads.map((entry) => entry.update?.[0]?.version)).toEqual([2, 3]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Personal y Planillas', exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: 'QA Edición Durante Guardado' })).toBeVisible();
  } finally {
    liberarPrimera();
    liberarSegunda();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const removed = await request.delete(personPath, { headers });
    expect([200, 204]).toContain(removed.status());
    expect(await (await request.get(personPath + '&select=id', { headers })).json()).toEqual([]);
  }
});
