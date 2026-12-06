import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const password = process.env.ERP_PASSWORD!;

type Headers = Record<string, string>;

const login = async (request: APIRequestContext, email: string): Promise<Headers> => {
  const response = await request.post(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    headers: { apikey: anonKey },
    data: { email, password },
  });
  expect(response.status(), await response.text()).toBe(200);
  const { access_token: accessToken } = await response.json();
  return { apikey: anonKey, Authorization: `Bearer ${accessToken}` };
};

const filaAsistencia = (id: string, fecha: string) => ({
  id,
  fecha,
  tipo: 'P',
  personal_id: 'ZZ-PER-REPORTES',
  horario_id: 'ZZ-HOR-REPORTES',
  asistio: true,
});

const errorCode = async (response: { json: () => Promise<unknown>; text: () => Promise<string> }) => {
  const body = await response.json().catch(async () => ({ message: await response.text() }));
  return typeof body === 'object' && body !== null && 'code' in body
    ? { code: String((body as { code: unknown }).code), message: String((body as { message?: unknown }).message ?? '') }
    : { code: 'sin-SQLSTATE', message: '' };
};

test('rechaza autorización de Asistencias y erp_persistir_lote sin residuos', { tag: '@autorizacion-asistencias' }, async ({ request }) => {
  test.setTimeout(60000);
  const roles: Array<{ nombre: string; headers: Headers }> = [
    { nombre: 'anon', headers: { apikey: anonKey } },
    { nombre: 'REC', headers: await login(request, 'rec@integracion.invalid') },
    { nombre: 'ENT', headers: await login(request, 'ent@integracion.invalid') },
  ];
  const intentos: string[] = [];
  const rechazos: string[] = [];
  const payloads = new Map<string, ReturnType<typeof filaAsistencia>>();

  for (const [indice, rol] of roles.entries()) {
    const asistenciaId = `QA-AUTH-ATT-${randomUUID()}`;
    const rpcId = `QA-AUTH-RPC-${randomUUID()}`;
    const asistenciaFecha = ['2099-01-05', '2099-01-19', '2099-02-02'][indice];
    const rpcFecha = ['2099-01-12', '2099-01-26', '2099-02-09'][indice];
    const asistenciaPayload = filaAsistencia(asistenciaId, asistenciaFecha);
    const rpcPayload = filaAsistencia(rpcId, rpcFecha);
    payloads.set(asistenciaId, asistenciaPayload);
    payloads.set(rpcId, rpcPayload);
    intentos.push(asistenciaId, rpcId);

    const insercion = await request.post(`${supabaseUrl}/rest/v1/asistencias`, {
      headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: asistenciaPayload,
    });
    const asistenciaCode = await errorCode(insercion);
    rechazos.push(`${rol.nombre}/asistencias=${asistenciaCode.code}`);
    console.log(`${rol.nombre}/asistencias: ${asistenciaCode.code} ${asistenciaCode.message}`);
    expect([400, 401], `${rol.nombre}: insertar Asistencia debe ser rechazado`).toContain(insercion.status());
    const expectedAsistenciaCode = rol.nombre === 'anon' ? '42501' : '23514';
    expect(asistenciaCode.code, `${rol.nombre}: insertar Asistencia debe devolver el SQLSTATE observado`).toBe(expectedAsistenciaCode);

    const lote = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: {
        p_payload: [{ name: 'asistencias', insert: [rpcPayload], update: [], delete: [] }],
      },
    });
    const loteCode = await errorCode(lote);
    rechazos.push(`${rol.nombre}/erp_persistir_lote=${loteCode.code}`);
    console.log(`${rol.nombre}/erp_persistir_lote: ${loteCode.code} ${loteCode.message}`);
    expect([400, 401, 403], `${rol.nombre}: erp_persistir_lote debe ser rechazado`).toContain(lote.status());
    expect(loteCode.code, `${rol.nombre}: erp_persistir_lote debe devolver SQLSTATE de autorización`).toBe('42501');
  }

  const admin = await login(request, process.env.ERP_USER!);
  // Repetir exactamente los payloads válidos con ADM demuestra que los seis
  // rechazos anteriores fueron autorización, no una validación de negocio.
  for (const id of intentos.filter((value) => value.includes('-ATT-'))) {
    const response = await request.post(`${supabaseUrl}/rest/v1/asistencias`, {
      headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: payloads.get(id),
    });
    expect(response.status(), `ADM debe aceptar ${id}`).toBe(201);
  }
  for (const id of intentos.filter((value) => value.includes('-RPC-'))) {
    const response = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...admin, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: { p_payload: [{ name: 'asistencias', insert: [payloads.get(id)], update: [], delete: [] }] },
    });
    expect(response.status(), `ADM debe aceptar el lote ${id}`).toBe(204);
  }
  const residuos = await Promise.all(intentos.map(async (id) => {
    const response = await request.get(`${supabaseUrl}/rest/v1/asistencias?id=eq.${encodeURIComponent(id)}&select=id`, {
      headers: admin,
    });
    expect(response.status(), `lectura ADM de ${id}`).toBe(200);
    return response.json();
  }));
  expect(residuos.flat(), 'ADM debe poder escribir los mismos seis payloads válidos').toHaveLength(6);
  console.log(`SQLSTATE verificados: ${rechazos.join(', ')}`);

  await Promise.all(intentos.map(async (id) => {
    const response = await request.delete(`${supabaseUrl}/rest/v1/asistencias?id=eq.${encodeURIComponent(id)}`, {
      headers: admin,
    });
    expect(response.status(), `limpieza ADM de ${id}`).toBe(204);
  }));
});
