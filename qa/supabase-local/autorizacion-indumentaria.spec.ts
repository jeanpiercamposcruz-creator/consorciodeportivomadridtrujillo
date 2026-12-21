import { expect, test, type APIRequestContext } from '@playwright/test';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const password = process.env.ERP_PASSWORD!;
type Headers = Record<string, string>;

const login = async (request: APIRequestContext, email: string): Promise<Headers> => {
  const response = await request.post(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    headers: { apikey: anonKey }, data: { email, password },
  });
  expect(response.status(), await response.text()).toBe(200);
  const { access_token: accessToken } = await response.json();
  return { apikey: anonKey, Authorization: `Bearer ${accessToken}` };
};

const codigoError = async (response: { json: () => Promise<unknown>; text: () => Promise<string> }) => {
  const body = await response.json().catch(async () => ({ message: await response.text() }));
  return typeof body === 'object' && body !== null && 'code' in body
    ? { code: String((body as { code: unknown }).code), message: String((body as { message?: unknown }).message ?? '') }
    : { code: 'sin-SQLSTATE', message: '' };
};

const venta = (id: string) => ({
  id, alumno_id: 'SINT-01', alumno_nombre: 'Ana Sintética', sede_id: 'SED-CSJ',
  prenda: 'Polo', talla: 'M', numero: null, fecha_pedido: '2099-01-01',
  fecha_entrega: null, precio_publico: 75, costo_confeccion: 35, estado: 'Activa',
});

test('Ventas exige ADM mediante Auth real, SQLSTATE y cero residuos', { tag: '@autorizacion-indumentaria' }, async ({ request }) => {
  test.setTimeout(60000);
  const roles: Array<{ nombre: string; headers: Headers }> = [
    { nombre: 'anon', headers: { apikey: anonKey } },
    { nombre: 'REC', headers: await login(request, 'rec@integracion.invalid') },
    { nombre: 'ENT', headers: await login(request, 'ent@integracion.invalid') },
  ];
  const baseId = Date.now();
  const ventasDirectas = roles.map((_, i) => `QA-KIT-${String(baseId + i).padStart(13, '0')}`);
  const ventasRpc = roles.map((_, i) => `QA-KIT-${String(baseId + roles.length + i).padStart(13, '0')}`);
  const todos = [...ventasDirectas, ...ventasRpc];

  for (const [i, rol] of roles.entries()) {
    const directa = await request.post(`${supabaseUrl}/rest/v1/kits_ventas`, {
      headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: venta(ventasDirectas[i]),
    });
    const directaError = await codigoError(directa);
    expect([400, 401, 403], `${rol.nombre}: POST directo debe rechazarse`).toContain(directa.status());
    expect(directaError.code, `${rol.nombre}: POST directo debe devolver SQLSTATE`).toBe('42501');

    const rpc = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: { p_payload: [{ name: 'kits_ventas', insert: [venta(ventasRpc[i])], update: [], delete: [] }] },
    });
    const rpcError = await codigoError(rpc);
    expect([400, 401, 403], `${rol.nombre}: RPC debe rechazarse`).toContain(rpc.status());
    expect(rpcError.code, `${rol.nombre}: RPC debe devolver SQLSTATE`).toBe('42501');
    console.log(`${rol.nombre}/kits_ventas=${directaError.code}, ${rol.nombre}/erp_persistir_lote=${rpcError.code}`);
  }

  const admin = await login(request, process.env.ERP_USER!);
  for (const id of ventasDirectas) {
    const response = await request.post(`${supabaseUrl}/rest/v1/kits_ventas`, {
      headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: venta(id),
    });
    expect(response.status(), await response.text()).toBe(201);
  }
  for (const id of ventasRpc) {
    const response = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: { p_payload: [{ name: 'kits_ventas', insert: [venta(id)], update: [], delete: [] }] },
    });
    expect(response.status(), await response.text()).toBe(204);
  }

  const ingresos = todos.map((id) => ({
    id: `QA-ING-${id.slice('QA-KIT-'.length)}`, fecha: '2099-01-01', sede_id: 'SED-CSJ',
    tipo: 'I', concepto: 'Indumentaria', detalle: 'SINT-01', monto: 75, origen: `kit|${id}`,
  }));
  const ledger = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
    headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    data: { p_payload: [{ name: 'caja_movimientos', insert: ingresos, update: [], delete: [] }] },
  });
  expect(ledger.status(), await ledger.text()).toBe(204);

  const lectura = await request.get(`${supabaseUrl}/rest/v1/kits_ventas?id=in.(${todos.join(',')})&select=id`, { headers: admin });
  expect(lectura.status(), await lectura.text()).toBe(200);
  expect(await lectura.json()).toHaveLength(todos.length);

  for (const id of todos) {
    const anulacion = await request.patch(`${supabaseUrl}/rest/v1/kits_ventas?id=eq.${encodeURIComponent(id)}`, {
      headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: { estado: 'Anulada' },
    });
    expect(anulacion.status(), await anulacion.text()).toBe(204);
  }
  const reversas = todos.map((id) => `REV-KIT-${id}`);
  const limpieza = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
    headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    data: { p_payload: [
      { name: 'kits_ventas', insert: [], update: [], delete: todos },
      { name: 'caja_movimientos', insert: [], update: [], delete: [...reversas, ...ingresos.map((x) => x.id)] },
    ] },
  });
  expect(limpieza.status(), await limpieza.text()).toBe(204);
  const final = await request.get(`${supabaseUrl}/rest/v1/kits_ventas?id=in.(${todos.join(',')})&select=id`, { headers: admin });
  expect(final.status()).toBe(200);
  expect(await final.json()).toEqual([]);
});
