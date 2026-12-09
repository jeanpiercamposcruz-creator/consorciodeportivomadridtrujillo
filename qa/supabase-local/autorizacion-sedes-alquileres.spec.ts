import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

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

const sqlstate = async (response: { json: () => Promise<unknown>; text: () => Promise<string> }) => {
  const body = await response.json().catch(async () => ({ message: await response.text() }));
  return typeof body === 'object' && body !== null && 'code' in body
    ? String((body as { code: unknown }).code)
    : 'sin-SQLSTATE';
};

const codigosUsados = new Set<string>(['LCA', 'LCB', 'CSJ', 'EST', 'QAR']);
const randomCode = () => {
  let code = '';
  do {
    code = [...randomUUID().replaceAll('-', '').slice(0, 3)]
      .map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');
  } while (codigosUsados.has(code));
  codigosUsados.add(code);
  return code;
};

test('Sedes y alquileres exigen ADM en Auth, RLS, REST y RPC', { tag: '@autorizacion-sedes-alquileres' }, async ({ request }) => {
  test.setTimeout(60_000);
  const roles: Array<{ nombre: string; headers: Headers }> = [
    { nombre: 'anon', headers: { apikey: anonKey } },
    { nombre: 'REC', headers: await login(request, 'rec@integracion.invalid') },
    { nombre: 'ENT', headers: await login(request, 'ent@integracion.invalid') },
  ];
  const adm = await login(request, process.env.ERP_USER!);
  const creados: Array<{ canal: 'REST' | 'RPC'; sede: string; contrato: string; sedeRow: Record<string, unknown>; contratoRow: Record<string, unknown>; lote: unknown[] }> = [];
  const crearPayload = (nombre: string, canal: 'REST' | 'RPC') => {
    const code = randomCode();
    const sede = 'QA-RLS-SED-' + randomUUID();
    const contrato = 'QA-RLS-CTR-' + randomUUID();
    const sedeRow = { id: sede, nombre: `Control RLS ${nombre} ${canal}`, codigo_corto: code, estado: 'Activo', costo_mensual: 10 };
    const contratoRow = {
      id: contrato, sede_id: sede, fecha_inicio: '2099-01-01', fecha_fin: '2099-12-31',
      monto_mensual: 120, vigente: false,
    };
    return {
      canal, sede, contrato, sedeRow, contratoRow,
      lote: [
        { name: 'sedes', insert: [sedeRow], update: [], delete: [] },
        { name: 'contratos_alquiler', insert: [contratoRow], update: [], delete: [] },
      ],
    };
  };

  try {
    for (const rol of roles) {
      const directo = crearPayload(rol.nombre, 'REST');
      const rpcPayload = crearPayload(rol.nombre, 'RPC');
      creados.push(directo, rpcPayload);

      const seatRest = await request.post(`${supabaseUrl}/rest/v1/sedes`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: directo.sedeRow,
      });
      expect([400, 401, 403], `${rol.nombre}: POST sedes`).toContain(seatRest.status());
      expect(await sqlstate(seatRest), `${rol.nombre}: POST sedes SQLSTATE`).toBe('42501');

      const contractRest = await request.post(`${supabaseUrl}/rest/v1/contratos_alquiler`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: directo.contratoRow,
      });
      expect([400, 401, 403], `${rol.nombre}: POST contratos_alquiler`).toContain(contractRest.status());
      expect(await sqlstate(contractRest), `${rol.nombre}: POST contratos SQLSTATE`).toBe('42501');

      const rpc = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        data: { p_payload: rpcPayload.lote },
      });
      expect([400, 401, 403], `${rol.nombre}: erp_persistir_lote`).toContain(rpc.status());
      expect(await sqlstate(rpc), `${rol.nombre}: RPC SQLSTATE`).toBe('42501');

      const lectura = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_obtener_lote`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json' }, data: {},
      });
      expect([400, 401, 403], `${rol.nombre}: erp_obtener_lote`).toContain(lectura.status());
      expect(await sqlstate(lectura), `${rol.nombre}: lectura RPC SQLSTATE`).toBe('42501');
      console.log(`${rol.nombre}: REST sedes=42501 contratos=42501; RPC persistir=42501 obtener=42501`);
    }
    // Los mismos datos que rechazaron anon/REC/ENT deben ser válidos para ADM.
    for (const item of creados.filter((x) => x.canal === 'REST')) {
      const seatRest = await request.post(`${supabaseUrl}/rest/v1/sedes`, {
        headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: item.sedeRow,
      });
      expect(seatRest.status(), await seatRest.text()).toBe(201);
      const contractRest = await request.post(`${supabaseUrl}/rest/v1/contratos_alquiler`, {
        headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: item.contratoRow,
      });
      expect(contractRest.status(), await contractRest.text()).toBe(201);
    }
    for (const item of creados.filter((x) => x.canal === 'RPC')) {
      const rpc = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
        headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        data: { p_payload: item.lote },
      });
      expect(rpc.status(), await rpc.text()).toBe(204);
    }
    const carga = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_obtener_lote`, {
      headers: { ...adm, 'Content-Type': 'application/json' }, data: {},
    });
    expect(carga.status(), await carga.text()).toBe(200);

    for (const item of creados) {
      const seat = await request.get(`${supabaseUrl}/rest/v1/sedes?id=eq.${encodeURIComponent(item.sede)}&select=id`, { headers: adm });
      const contract = await request.get(`${supabaseUrl}/rest/v1/contratos_alquiler?id=eq.${encodeURIComponent(item.contrato)}&select=id`, { headers: adm });
      expect(await seat.json()).toHaveLength(1);
      expect(await contract.json()).toHaveLength(1);
    }
    console.log('ADM: REST, ERP RPC de lectura/escritura y las tres parejas idénticas aceptadas.');
  } finally {
    for (const item of creados) {
      const contract = await request.delete(`${supabaseUrl}/rest/v1/contratos_alquiler?id=eq.${encodeURIComponent(item.contrato)}`, {
        headers: { ...adm, Prefer: 'return=minimal' },
      });
      expect(contract.status(), 'limpieza contrato ADM').toBe(204);
      const seat = await request.delete(`${supabaseUrl}/rest/v1/sedes?id=eq.${encodeURIComponent(item.sede)}`, {
        headers: { ...adm, Prefer: 'return=minimal' },
      });
      expect(seat.status(), 'limpieza sede ADM').toBe(204);
    }
    for (const item of creados) {
      const seat = await request.get(`${supabaseUrl}/rest/v1/sedes?id=eq.${encodeURIComponent(item.sede)}&select=id`, { headers: adm });
      const contract = await request.get(`${supabaseUrl}/rest/v1/contratos_alquiler?id=eq.${encodeURIComponent(item.contrato)}&select=id`, { headers: adm });
      expect(await seat.json(), 'sin sede residual').toEqual([]);
      expect(await contract.json(), 'sin contrato residual').toEqual([]);
    }
  }
});
