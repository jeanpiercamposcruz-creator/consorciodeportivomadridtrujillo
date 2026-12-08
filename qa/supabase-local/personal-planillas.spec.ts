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
    const saved = await request.post(rest + 'rpc/erp_persistir_lote', {
      headers: headersA,
      data: { p_payload: [{ name: 'personal', insert: [], update: [{ ...snapshotA[0], precio_hora: 40 }], delete: [] }] },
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
