import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');
const url = new URL(process.env.ERP_SQL_TEST_URL || '');
if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '54322') {
  throw new Error('Sedes/alquileres solo se ejecuta contra Supabase local en 127.0.0.1:54322.');
}
const pool = new Pool({ connectionString: url.toString(), connectionTimeoutMillis: 10_000, statement_timeout: 20_000, lock_timeout: 10_000 });
const migration = readFileSync(new URL('../../supabase/migrations/20261207120000_integridad_sedes_contratos_alquileres.sql', import.meta.url), 'utf8');
const historicalMigration = readFileSync(new URL('../../supabase/migrations/20261207130000_integridad_historica_alquileres.sql', import.meta.url), 'utf8');
const closureMigration = readFileSync(new URL('../../supabase/migrations/20261207140000_proteger_historial_contratos_alquiler.sql', import.meta.url), 'utf8');
const id = () => 'QA-SED-' + randomUUID();
const code = () => [...randomUUID().replaceAll('-', '').slice(0, 3)].map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');
const codigoLibre = async () => {
  for (let intento = 0; intento < 30; intento++) {
    const candidate = code();
    if (!(await pool.query('SELECT 1 FROM public.sedes WHERE upper(btrim(codigo_corto))=$1', [candidate])).rowCount) return candidate;
  }
  throw new Error('No se encontró un código de sede QA libre.');
};
const limpiarFixtures = async (sedes) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Solo hay fixtures sintéticos de este test: permite retirar también el
    // contrato histórico de prueba tras verificar que el trigger lo protege.
    await client.query("SET LOCAL session_replication_role = 'replica'");
    await client.query('DELETE FROM public.contratos_alquiler WHERE sede_id = ANY($1::text[])', [sedes]);
    await client.query('DELETE FROM public.sedes WHERE id = ANY($1::text[])', [sedes]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};
const date = (base, days) => {
  const d = new Date(base + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

try {
  console.log('SQL sedes-alquileres: reproducción del código duplicado antes del blindaje');
  const legacyCode = await codigoLibre();
  const legacyIds = [id(), id()];
  await pool.query('DROP TRIGGER IF EXISTS trg_validar_codigo_corto_sede ON public.sedes');
  await pool.query('DROP INDEX IF EXISTS public.sedes_codigo_corto_normalizado_uidx');
  await pool.query(
    'INSERT INTO public.sedes (id,nombre,codigo_corto,estado) VALUES ($1,$3,$2,\'Activo\'),($4,$5,$6,\'Activo\')',
    [legacyIds[0], legacyCode, 'Reproducción previa', legacyIds[1], 'Duplicado previo', ` ${legacyCode.toLowerCase()} `],
  );
  assert.equal((await pool.query('SELECT count(*) FROM public.sedes WHERE upper(btrim(codigo_corto))=$1', [legacyCode])).rows[0].count, '2');
  await assert.rejects(
    pool.query(migration),
    (error) => error.code === '23505'
      && error.message.includes('duplicados históricos normalizados')
      && error.detail.includes(`código normalizado '${legacyCode}'`)
      && legacyIds.every((legacyId) => error.detail.includes(`id='${legacyId}'`))
      && error.detail.includes(`codigo_corto=' ${legacyCode.toLowerCase()} '`)
      && error.hint.includes('no modifica datos históricos'),
  );
  assert.deepEqual(
    (await pool.query('SELECT id,codigo_corto FROM public.sedes WHERE id = ANY($1::text[]) ORDER BY id', [legacyIds])).rows,
    legacyIds.map((legacyId, index) => ({ id: legacyId, codigo_corto: index === 0 ? legacyCode : ` ${legacyCode.toLowerCase()} ` }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
  assert.equal((await pool.query("SELECT to_regclass('public.sedes_codigo_corto_normalizado_uidx')")).rows[0].to_regclass, null);
  await pool.query('DELETE FROM public.sedes WHERE id = ANY($1::text[])', [legacyIds]);
  console.log('OK: diagnóstico aborta con los conflictos normalizados exactos y conserva todas las filas históricas sintéticas');
  await pool.query(migration);
  await pool.query(historicalMigration);
  await pool.query(closureMigration);
  await pool.query(`
    INSERT INTO public.sedes (id,nombre,estado)
    VALUES ('SED-LOCAL-LEGADO','Sede histórica sintética','Activo')
    ON CONFLICT (id) DO UPDATE SET estado=EXCLUDED.estado
  `);

  console.log('SQL sedes-alquileres: unicidad, formato, contratos y concurrencia');
  const sede = id();
  const sedeConcurrente = id();
  const codigo = await codigoLibre();
  const codigoConcurrente = await codigoLibre();
  const inserted = [];
  const day = (await pool.query('SELECT current_date::text AS hoy')).rows[0].hoy;
  const scheduledClient = await pool.connect();
  const scheduledSede = id();
  try {
    await scheduledClient.query('BEGIN');
    await scheduledClient.query('INSERT INTO public.sedes (id,nombre,codigo_corto,estado) VALUES ($1,$2,$3,\'Activo\')', [scheduledSede, 'Sede QA contrato futuro', await codigoLibre()]);
    await scheduledClient.query(
      `INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
       VALUES ($1,$3,$4::date - 5,$4::date + 2,100,true),($2,$3,$4::date + 10,$4::date + 20,120,true)`,
      ['QA-CTR-CURRENT-' + randomUUID(), 'QA-CTR-FUTURE-' + randomUUID(), scheduledSede, day],
    );
    assert.equal((await scheduledClient.query('SELECT count(*) FROM public.contratos_alquiler WHERE sede_id=$1 AND vigente', [scheduledSede])).rows[0].count, '2');
    await scheduledClient.query('ROLLBACK');
  } catch (error) {
    await scheduledClient.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    scheduledClient.release();
  }
  console.log('OK: un contrato futuro conserva vigente el contrato actual no solapado');
  try {
    await pool.query(
      'INSERT INTO public.sedes (id,nombre,codigo_corto,estado,costo_mensual) VALUES ($1,$2,$3,\'Activo\',20)',
      [sede, 'Sede QA alquiler', codigo],
    );
    inserted.push(sede);
    await assert.rejects(
      pool.query('INSERT INTO public.sedes (id,nombre,codigo_corto) VALUES ($1,$2,$3)', [id(), 'Código duplicado', codigo]),
      (e) => e.code === '23505',
    );
    await assert.rejects(
      pool.query('INSERT INTO public.sedes (id,nombre,codigo_corto) VALUES ($1,$2,$3)', [sede, 'ID duplicado', code()]),
      (e) => e.code === '23505',
    );
    await assert.rejects(
      pool.query('INSERT INTO public.sedes (id,nombre,codigo_corto) VALUES ($1,$2,$3)', [id(), 'Formato inválido', 'aa']),
      (e) => e.code === '23514',
    );
    await assert.rejects(
      pool.query('INSERT INTO public.sedes (id,nombre,codigo_corto) VALUES ($1,$2,$3)', [id(), 'Formato inválido', codigo.toLowerCase()]),
      (e) => e.code === '23514',
    );

    const contractId = 'QA-CTR-' + randomUUID();
    const start = date(day, 0);
    const end = date(day, 20);
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual) VALUES ($1,$2,$3,$3,100)',
        [contractId + '-igual', sede, start],
      ),
      (e) => e.code === '23514',
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual) VALUES ($1,$2,$3,$4,100)',
        [contractId + '-invertido', sede, end, start],
      ),
      (e) => e.code === '23514',
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual) VALUES ($1,$2,$3,$4,0)',
        [contractId + '-cero', sede, start, end],
      ),
      (e) => e.code === '23514',
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual) VALUES ($1,$2,$3,$4,-1)',
        [contractId + '-negativo', sede, start, end],
      ),
      (e) => e.code === '23514',
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual) VALUES ($1,$2,$3,$4,100000)',
        [contractId + '-maximo', sede, start, end],
      ),
      (e) => e.code === '23514',
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual) VALUES ($1,$2,$3,$4,100.001)',
        [contractId + '-precision', sede, start, end],
      ),
      (e) => e.code === '23514',
    );

    await pool.query(
      'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) VALUES ($1,$2,$3,$4,100,true)',
      [contractId, sede, start, end],
    );
    await pool.query(
      'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) VALUES ($1,$2,$3,$4,110,false)',
      [contractId + '-historic', sede, date(day, -30), date(day, -20)],
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) VALUES ($1,$2,$3,$4,115,false)',
        [contractId + '-historic-overlap', sede, date(day, -25), date(day, -15)],
      ),
      (e) => e.code === '23P01',
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) VALUES ($1,$2,$3,$4,120,true)',
        [contractId + '-overlap', sede, date(day, 5), date(day, 25)],
      ),
      (e) => e.code === '23P01',
    );

    await pool.query('INSERT INTO public.sedes (id,nombre,codigo_corto,estado) VALUES ($1,$2,$3,\'Activo\')', [sedeConcurrente, 'Sede QA concurrente', codigoConcurrente]);
    inserted.push(sedeConcurrente);
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await Promise.all([a.query("SET erp.rol = 'ADM'"), b.query("SET erp.rol = 'ADM'")]);
      const respuestas = await Promise.allSettled([
        a.query('INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) VALUES ($1,$2,$3,$4,200,true)', ['QA-CTR-' + randomUUID(), sedeConcurrente, start, end]),
        b.query('INSERT INTO public.contratos_alquiler (id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente) VALUES ($1,$2,$3,$4,210,true)', ['QA-CTR-' + randomUUID(), sedeConcurrente, start, end]),
      ]);
      assert.equal(respuestas.filter((x) => x.status === 'fulfilled').length, 1);
      assert.equal(respuestas.filter((x) => x.status === 'rejected').length, 1);
      const rechazo = respuestas.find((x) => x.status === 'rejected');
      assert.ok(['23P01', '23505'].includes(rechazo.reason.code));
      assert.equal((await pool.query('SELECT count(*) FROM public.contratos_alquiler WHERE sede_id=$1 AND vigente', [sedeConcurrente])).rows[0].count, '1');
    } finally {
      a.release();
      b.release();
    }
    console.log('OK: código e ID únicos, formato, fechas/importes, vigencia, superposición y dos ADM concurrentes');
  } finally {
    await limpiarFixtures(inserted);
  }

  console.log('SQL sedes-alquileres: rollback ante contrato histórico solapado');
  const rollbackClient = await pool.connect();
  const rollbackSede = 'QA-CTR-RB-' + randomUUID();
  try {
    await rollbackClient.query('BEGIN');
    await rollbackClient.query(
      'INSERT INTO public.sedes (id,nombre,codigo_corto,estado) VALUES ($1,$2,$3,\'Activo\')',
      [rollbackSede, 'Sede QA rollback alquiler', await codigoLibre()],
    );
    await rollbackClient.query(
      `INSERT INTO public.contratos_alquiler(id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
       VALUES ($1,$2,$3::date - 2,$3::date + 2,80,false)`,
      ['QA-CTR-RB-A-' + randomUUID(), rollbackSede, day],
    );
    await assert.rejects(
      rollbackClient.query(
        `INSERT INTO public.contratos_alquiler(id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
         VALUES ($1,$2,$3::date - 1,$3::date + 3,90,false)`,
        ['QA-CTR-RB-B-' + randomUUID(), rollbackSede, day],
      ),
      (e) => e.code === '23P01',
    );
    await rollbackClient.query('ROLLBACK');
  } catch (error) {
    await rollbackClient.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    rollbackClient.release();
  }
  assert.equal((await pool.query('SELECT count(*) FROM public.sedes WHERE id=$1', [rollbackSede])).rows[0].count, '0');
  assert.equal((await pool.query('SELECT count(*) FROM public.contratos_alquiler WHERE sede_id=$1', [rollbackSede])).rows[0].count, '0');
  console.log('OK: SQLSTATE 23P01 revierte sede y contrato parciales; cero residuos');

  const historicalClient = await pool.connect();
  const historicalSede = id();
  const historicalContract = 'QA-CTR-HIST-' + randomUUID();
  try {
    await historicalClient.query('BEGIN');
    await historicalClient.query('INSERT INTO public.sedes (id,nombre,codigo_corto,estado) VALUES ($1,$2,$3,\'Activo\')', [historicalSede, 'Sede QA contrato histórico', await codigoLibre()]);
    await historicalClient.query(
      `INSERT INTO public.contratos_alquiler(id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
       VALUES ($1,$2,$3::date - 30,$3::date - 10,80,false)`, [historicalContract, historicalSede, day],
    );
    await historicalClient.query('SAVEPOINT before_history_update');
    await assert.rejects(historicalClient.query('UPDATE public.contratos_alquiler SET monto_mensual=90 WHERE id=$1', [historicalContract]), (e) => e.code === '23514');
    await historicalClient.query('ROLLBACK TO SAVEPOINT before_history_update');
    await historicalClient.query('SAVEPOINT before_history_delete');
    await assert.rejects(historicalClient.query('DELETE FROM public.contratos_alquiler WHERE id=$1', [historicalContract]), (e) => e.code === '23514');
    await historicalClient.query('ROLLBACK TO SAVEPOINT before_history_delete');
    assert.equal(Number((await historicalClient.query('SELECT monto_mensual FROM public.contratos_alquiler WHERE id=$1', [historicalContract])).rows[0].monto_mensual), 80);
    await historicalClient.query('ROLLBACK');
  } catch (error) {
    await historicalClient.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    historicalClient.release();
  }
  console.log('OK: contratos históricos rechazan UPDATE y DELETE (SQLSTATE 23514), sin residuos');

  const refs = await pool.query(`
    SELECT conrelid::regclass::text AS tabla
      FROM pg_constraint
     WHERE contype='f' AND confrelid='public.sedes'::regclass
  `);
  const tablas = new Set(refs.rows.map((r) => r.tabla.replace('public.', '')));
  for (const tabla of ['alumnos', 'horarios', 'contratos_alquiler', 'caja_movimientos', 'kits_ventas', 'personal_sedes', 'preregistros']) {
    assert.ok(tablas.has(tabla), `falta FK restrictiva desde ${tabla} a sedes`);
  }
  const attendance = await pool.connect();
  try {
    await attendance.query('BEGIN');
    const attendanceId = 'QA-SED-ATT-' + randomUUID();
    await attendance.query(`
      INSERT INTO public.asistencias (id,fecha,tipo,alumno_id,horario_id,asistio,pago_campo)
      VALUES ($1, current_date - ((extract(isodow FROM current_date)::int + 6) % 7), 'A', 'SINT-01', 'HOR-0001', true, false)
    `, [attendanceId]);
    await attendance.query('SAVEPOINT antes_borrar_horario');
    await assert.rejects(attendance.query("DELETE FROM public.horarios WHERE id='HOR-0001'"), (e) => e.code === '23503');
    await attendance.query('ROLLBACK TO SAVEPOINT antes_borrar_horario');
    await attendance.query('SAVEPOINT antes_borrar_alumno');
    await assert.rejects(attendance.query("DELETE FROM public.alumnos WHERE id='SINT-01'"), (e) => e.code === '23503');
    await attendance.query('ROLLBACK TO SAVEPOINT antes_borrar_alumno');
    await attendance.query('ROLLBACK');
  } catch (error) {
    await attendance.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    attendance.release();
  }
  const fixture = await pool.query(`
    SELECT
      (SELECT count(*) FROM public.kits_ventas WHERE sede_id='SED-LOCAL-LEGADO') AS ventas,
      (SELECT count(*) FROM public.caja_movimientos WHERE sede_id='SED-LOCAL-LEGADO') AS caja
  `);
  assert.ok(Number(fixture.rows[0].ventas) > 0 && Number(fixture.rows[0].caja) > 0, 'la sede legacy debe tener venta y Caja para la reproducción FK');
  await assert.rejects(pool.query("DELETE FROM public.sedes WHERE id='SED-LOCAL-LEGADO'"), (e) => e.code === '23503');
  assert.equal((await pool.query("SELECT count(*) FROM public.sedes WHERE id='SED-LOCAL-LEGADO'")).rows[0].count, '1');

  console.log('OK: integridad referencial conserva sede con ventas y movimientos de Caja');
} finally {
  await pool.end();
}
