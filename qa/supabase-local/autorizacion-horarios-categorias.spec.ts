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

const errorCode = async (response: { json: () => Promise<unknown>; text: () => Promise<string> }) => {
  const body = await response.json().catch(async () => ({ message: await response.text() }));
  return typeof body === 'object' && body !== null && 'code' in body
    ? { code: String((body as { code: unknown }).code), message: String((body as { message?: unknown }).message ?? '') }
    : { code: 'sin-SQLSTATE', message: '' };
};

const codigosReservados = new Set(['LCA', 'LCB', 'CSJ', 'EST', 'QAR']);
const shortCode = () => {
  let code = '';
  do {
    code = [...randomUUID().replaceAll('-', '').slice(0, 3)]
      .map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');
  } while (codigosReservados.has(code));
  codigosReservados.add(code);
  return code;
};

test('Horarios y Categorías: Auth real, RLS, REST, RPC y concurrencia de dos ADM', { tag: '@autorizacion-horarios-categorias' }, async ({ request }) => {
  test.setTimeout(90_000);
  const id = randomUUID();
  const sedeId = `QA-HC-SEDE-${id}`;
  const ids = {
    rest: `QA-HC-REST-${id}`,
    rpc: `QA-HC-RPC-${id}`,
    raceA: `QA-HC-RACE-A-${id}`,
    raceB: `QA-HC-RACE-B-${id}`,
  };
  const adm = await login(request, process.env.ERP_USER!);
  const adm2 = await login(request, process.env.ERP_SECOND_ADM!);
  const roles: Array<{ nombre: string; headers: Headers }> = [
    { nombre: 'anon', headers: { apikey: anonKey } },
    { nombre: 'REC', headers: await login(request, 'rec@integracion.invalid') },
    { nombre: 'ENT', headers: await login(request, 'ent@integracion.invalid') },
  ];
  const fecha = new Date();
  const fechaLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha);
  const anioLima = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(fecha));
  const diaLima = new Date(`${fechaLima}T12:00:00-05:00`).getUTCDay() || 7;
  const schedule = (scheduleId: string, category: number, start = '20:00', end = '20:30') => ({
    id: scheduleId, sede_id: sedeId, deporte_id: 'DEP-LOCAL', categoria: category,
    hora_inicio: start, hora_fin: end, dia_semana: String(diaLima), estado: 'Activo',
  });
  const rejectedIds = roles.flatMap((_, i) => [`QA-HC-DIRECT-${id}-${i}`, `QA-HC-RPC-${id}-${i}`]);
  const allScheduleIds = [...Object.values(ids), ...rejectedIds];

  try {
    const sede = await request.post(`${supabaseUrl}/rest/v1/sedes`, {
      headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: { id: sedeId, nombre: 'Sede temporal prueba Horarios', codigo_corto: shortCode(), estado: 'Activo', costo_mensual: 0 },
    });
    expect(sede.status(), await sede.text()).toBe(201);

    const scheduleRows = [
      schedule(ids.rest, anioLima - 5),
      schedule(ids.rpc, anioLima - 6),
      schedule(ids.raceA, anioLima - 8, '21:00', '22:00'),
      schedule(ids.raceB, anioLima - 8, '21:30', '22:30'),
    ];
    for (const rol of roles) {
      const directRow = schedule(rejectedIds[roles.indexOf(rol) * 2], anioLima - 7);
      const direct = await request.post(`${supabaseUrl}/rest/v1/horarios`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: directRow,
      });
      const directError = await errorCode(direct);
      expect([400, 401, 403], `${rol.nombre}: REST horarios`).toContain(direct.status());
      expect(directError.code, `${rol.nombre}: REST SQLSTATE`).toBe('42501');

      const rpcRow = schedule(rejectedIds[roles.indexOf(rol) * 2 + 1], anioLima - 9);
      const rpc = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        data: { p_payload: [{ name: 'horarios', insert: [rpcRow], update: [], delete: [] }] },
      });
      const rpcError = await errorCode(rpc);
      expect([400, 401, 403], `${rol.nombre}: RPC horarios`).toContain(rpc.status());
      expect(rpcError.code, `${rol.nombre}: RPC SQLSTATE`).toBe('42501');

      const lote = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_obtener_lote`, {
        headers: { ...rol.headers, 'Content-Type': 'application/json' }, data: {},
      });
      expect([400, 401, 403], `${rol.nombre}: RLS lote`).toContain(lote.status());
      expect((await errorCode(lote)).code, `${rol.nombre}: RLS lote SQLSTATE`).toBe('42501');
      console.log(`${rol.nombre}: horarios REST=42501, erp_persistir_lote=42501, erp_obtener_lote=42501`);
    }

    const directAdm = await request.post(`${supabaseUrl}/rest/v1/horarios`, {
      headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: scheduleRows[0],
    });
    expect(directAdm.status(), await directAdm.text()).toBe(201);
    const rpcAdm = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      data: { p_payload: [{ name: 'horarios', insert: [scheduleRows[1]], update: [], delete: [] }] },
    });
    expect(rpcAdm.status(), await rpcAdm.text()).toBe(204);
    const cargaAdm = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_obtener_lote`, {
      headers: { ...adm, 'Content-Type': 'application/json' }, data: {},
    });
    expect(cargaAdm.status(), await cargaAdm.text()).toBe(200);
    for (const role of roles) {
      const hidden = await request.get(`${supabaseUrl}/rest/v1/horarios?id=eq.${encodeURIComponent(ids.rest)}&select=id`, { headers: role.headers });
      if (role.nombre === 'anon') {
        expect([401, 403], `${role.nombre}: lectura no autenticada`).toContain(hidden.status());
      } else {
        expect(hidden.status(), `${role.nombre}: SELECT RLS`).toBe(200);
        expect(await hidden.json(), `${role.nombre}: horario no visible por RLS`).toEqual([]);
      }
    }
    console.log('ADM: alta REST y RPC aceptadas; lectura RPC autorizada; los horarios quedan ocultos por RLS a anon/REC/ENT.');

    // Dos cuentas ADM independientes compiten por el mismo intervalo de
    // sede/categoría/día; el advisory lock y el trigger permiten solo un alta.
    const carreras = await Promise.all([
      request.post(`${supabaseUrl}/rest/v1/horarios`, {
        headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: scheduleRows[2],
      }),
      request.post(`${supabaseUrl}/rest/v1/horarios`, {
        headers: { ...adm2, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: scheduleRows[3],
      }),
    ]);
    expect(carreras.map((r) => r.status()).sort((a, b) => a - b)).toEqual([201, 400]);
    const carreraRechazada = carreras.find((r) => r.status() !== 201)!;
    expect(await errorCode(carreraRechazada)).toMatchObject({ code: '23514' });
    const leidas = await Promise.all([ids.raceA, ids.raceB].map(async (scheduleId) => {
      const response = await request.get(`${supabaseUrl}/rest/v1/horarios?id=eq.${encodeURIComponent(scheduleId)}&select=id`, { headers: adm });
      expect(response.status()).toBe(200);
      return response.json() as Promise<Array<{ id: string }>>;
    }));
    expect(leidas.flat()).toHaveLength(1);
    console.log('Dos sesiones Auth ADM concurrentes: una escritura aceptada y una rechazada con 23514; una fila persistida.');
  } finally {
    const clean = await request.delete(`${supabaseUrl}/rest/v1/horarios?id=in.(${allScheduleIds.map(encodeURIComponent).join(',')})`, {
      headers: { ...adm, Prefer: 'return=minimal' },
    });
    expect([200, 204], 'limpieza de horarios temporales').toContain(clean.status());
    const verifica = await request.get(`${supabaseUrl}/rest/v1/horarios?id=in.(${allScheduleIds.map(encodeURIComponent).join(',')})&select=id`, { headers: adm });
    expect(verifica.status()).toBe(200);
    expect(await verifica.json(), 'cero horarios residuales').toEqual([]);
    const limpiaSede = await request.delete(`${supabaseUrl}/rest/v1/sedes?id=eq.${encodeURIComponent(sedeId)}`, {
      headers: { ...adm, Prefer: 'return=minimal' },
    });
    // Si la creación inicial falló, una respuesta vacía no representa residuo.
    expect([200, 204], 'limpieza de sede temporal').toContain(limpiaSede.status());
    const sedeFinal = await request.get(`${supabaseUrl}/rest/v1/sedes?id=eq.${encodeURIComponent(sedeId)}&select=id`, { headers: adm });
    expect(await sedeFinal.json(), 'cero sedes residuales').toEqual([]);
  }
});

test('Horarios históricos: desactivar sin mutar otros campos por REST y RPC', { tag: '@autorizacion-horarios-categorias' }, async ({ request }) => {
  const adm = await login(request, process.env.ERP_USER!);
  const url = `${supabaseUrl}/rest/v1/horarios?id=eq.ZZ-HOR-EDITABLE`;
  const read = async () => {
    const response = await request.get(`${supabaseUrl}/rest/v1/horarios?id=eq.ZZ-HOR-EDITABLE&select=id,sede_id,deporte_id,categoria,hora_inicio,hora_fin,dia_semana,estado`, { headers: adm });
    expect(response.status(), await response.text()).toBe(200);
    const rows = await response.json();
    expect(rows).toHaveLength(1);
    return rows[0] as Record<string, string | number>;
  };
  const original = await read();
  const changed = { ...original, estado: 'Inactivo', hora_fin: original.hora_fin === '23:59' ? '23:58' : '23:59' };
  const expectReject = async (response: { status: () => number; json: () => Promise<unknown>; text: () => Promise<string> }, via: string) => {
    expect([400, 409], `${via}: HTTP`).toContain(response.status());
    expect(await errorCode(response), `${via}: se debe bloquear el cambio combinado`).toMatchObject({ code: '23514' });
  };

  try {
    const rest = await request.patch(url, {
      headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: changed,
    });
    await expectReject(rest, 'REST');
    expect(await read()).toEqual(original);

    const rpc = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...adm, 'Content-Type': 'application/json' },
      data: { p_payload: [{ name: 'horarios', insert: [], update: [changed], delete: [] }] },
    });
    await expectReject(rpc, 'erp_persistir_lote');
    expect(await read()).toEqual(original);

    const deactivate = await request.patch(url, {
      headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: { estado: 'Inactivo' },
    });
    expect(deactivate.status(), await deactivate.text()).toBe(204);
    expect(await read()).toMatchObject({ estado: 'Inactivo', hora_fin: original.hora_fin });
    const reactivate = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...adm, 'Content-Type': 'application/json' },
      data: { p_payload: [{ name: 'horarios', insert: [], update: [{ ...original, estado: 'Activo' }], delete: [] }] },
    });
    expect(reactivate.status(), await reactivate.text()).toBe(204);
    expect(await read()).toEqual(original);

    const crossDisciplineId = `QA-HC-XDISC-${randomUUID()}`;
    const crossDiscipline = await request.post(`${supabaseUrl}/rest/v1/rpc/erp_persistir_lote`, {
      headers: { ...adm, 'Content-Type': 'application/json' },
      data: { p_payload: [
        { name: 'horarios', insert: [{
          id: crossDisciplineId, sede_id: original.sede_id, deporte_id: 'DEP-VOL',
          categoria: Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date())) - 7,
          hora_inicio: original.hora_inicio, hora_fin: original.hora_fin,
          dia_semana: original.dia_semana, estado: 'Activo',
        }], update: [], delete: [] },
        { name: 'horario_profesores', insert: [{ id: `${crossDisciplineId}-coach`, horario_id: crossDisciplineId, personal_id: 'ZZ-PER-REPORTES' }], update: [], delete: [] },
      ] },
    });
    await expectReject(crossDiscipline, 'solape al cambiar disciplina vía RPC');
    const residual = await request.get(`${supabaseUrl}/rest/v1/horarios?id=eq.${encodeURIComponent(crossDisciplineId)}&select=id`, { headers: adm });
    expect(await residual.json(), 'RPC revierte el horario al fallar la asignación del entrenador').toEqual([]);
    console.log('Horario con entrenador asignado: REST y RPC rechazaron desactivar+cambiar hora (23514); desactivación pura preservó los campos.');
  } finally {
    await request.patch(url, {
      headers: { ...adm, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, data: original,
    });
  }
});
