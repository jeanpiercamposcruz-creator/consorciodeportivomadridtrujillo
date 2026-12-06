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

const filaAsistencia = (id: string) => ({
  id,
  fecha: '2023-01-02',
  tipo: 'P',
  personal_id: 'ZZ-PER-REPORTES',
  horario_id: 'ZZ-HOR-REPORTES',
  asistio: false,
  pago_campo: null,
});

test('rechaza autorización de Asistencias y erp_persistir_lote sin residuos', { tag: '@autorizacion-asistencias' }, async ({ request }) => {
  test.setTimeout(60000);
  const roles: Array<{ nombre: string; headers: Headers }> = [
    { nombre: 'anon', headers: { apikey: anonKey } },
    { nombre: 'REC', headers: await login(request, 'rec@integracion.invalid') },
    { nombre: 'ENT', headers: await login(request, 'ent@integracion.invalid') },
  ];
  const intentos: string[] = [];

  for (const rol of roles) {
    const asistenciaId = `QA-AUTH-ATT-${randomUUID()}`;
    const rpcId = `QA-AUTH-RPC-${randomUUID()}`;
    intentos.push(asistenciaId, rpcId);

    const insercion = await request.post(`${supabaseUrl}/rest/v1/asistencias`, {
      headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: filaAsistencia(asistenciaId),
    });
    // Un trigger invoker puede evaluar antes de que PostgREST traduzca la
    // política RLS; en ese caso el rechazo de una operación válida llega como
    // HTTP 400 (SQLSTATE 23514), pero la lectura ADM confirma que no escribió.
    expect([400, 401, 403], `${rol.nombre}: insertar Asistencia debe ser rechazado`).toContain(insercion.status());

    const lote = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: {
        p_payload: [{ name: 'asistencias', insert: [filaAsistencia(rpcId)], update: [], delete: [] }],
      },
    });
    // anon no tiene EXECUTE; REC/ENT llegan a la guardia 42501 del RPC.
    expect(rol.nombre === 'anon' ? [401, 403] : [400, 401, 403],
      `${rol.nombre}: erp_persistir_lote debe ser rechazado`).toContain(lote.status());
  }

  const admin = await login(request, process.env.ERP_USER!);
  const residuos = await Promise.all(intentos.map(async (id) => {
    const response = await request.get(`${supabaseUrl}/rest/v1/asistencias?id=eq.${encodeURIComponent(id)}&select=id`, {
      headers: admin,
    });
    expect(response.status(), `lectura ADM de ${id}`).toBe(200);
    return response.json();
  }));
  expect(residuos.flat(), 'ningún intento de autorización debe escribir Asistencias').toEqual([]);
});
