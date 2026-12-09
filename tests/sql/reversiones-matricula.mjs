// Ejecutar en un PostgreSQL local y desechable, con pg disponible en NODE_PATH.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { Pool } = createRequire(import.meta.url)('pg');

const url = new URL(process.env.ERP_SQL_TEST_URL);
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/erp_reversiones_test');
assert.equal(url.search, '');

const pool = new Pool({ connectionString: url.href });
const migration = (file) => readFileSync(new URL('../../supabase/migrations/' + file, import.meta.url), 'utf8');
const ingreso = (db, id, sede, monto) => db.query(
  "INSERT INTO caja_movimientos VALUES ($1, '2026-12-06', $2, 'I', 'Matrícula / mensualidad', 'fixture', $3, NULL)",
  [id, sede, monto],
);
const reverso = (db, id, sede, monto, original) => db.query(
  "INSERT INTO caja_movimientos VALUES ($1, '2026-12-06', $2, 'E', 'Reversión de pago de matrícula', 'fixture', $3, $4)",
  [id, sede, monto, original === null ? null : 'reversion:' + original],
);
const rechaza = (promise, message, code = '23514') =>
  assert.rejects(promise, { code, message });

async function run() {
  await pool.query(`
    DO $roles$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
    END $roles$;
    CREATE TABLE alumnos (id text, nombres text, apellidos text, dni text,
      horario_id text, estado text, fecha_nacimiento date, sede_id text, deporte_id text,
      costo_matricula numeric, costo_mensualidad numeric, meses integer, monto_pagado numeric, monto_pagar_hoy numeric);
    CREATE TABLE horarios (id text, categoria integer, sede_id text, deporte_id text);
    CREATE FUNCTION rol_actual() RETURNS text LANGUAGE sql
    AS $$ SELECT current_setting('erp.rol', true) $$;
    CREATE TABLE caja_movimientos (
      id text PRIMARY KEY, fecha date, sede_id text, tipo text, concepto text,
      detalle text, monto numeric, origen text
    );
    ALTER TABLE caja_movimientos ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON caja_movimientos TO authenticated;
    CREATE POLICY acc_caja_movimientos ON caja_movimientos TO authenticated
      USING (rol_actual() = 'ADM') WITH CHECK (rol_actual() = 'ADM');
  `);
  await pool.query(migration('20261127203226_qa_att_guard_secundaria_estricta.sql'));
  await pool.query(`
    CREATE TRIGGER trg_validar_reversion_pago_matricula
    BEFORE INSERT OR UPDATE OR DELETE ON caja_movimientos
    FOR EACH ROW EXECUTE FUNCTION fn_validar_reversion_pago_matricula();
  `);
  await pool.query(migration('20261204103000_reforzar_inmutabilidad_ledger_matricula.sql'));
  await ingreso(pool, 'ingreso-a', 'A', 70);
  await ingreso(pool, 'ingreso-b', 'B', 30);
  await ingreso(pool, 'ingreso-legado', 'A', 30);
  await reverso(pool, 'reverso-legado', 'B', 5, 'ingreso-legado');
  const originales = (await pool.query('SELECT * FROM caja_movimientos ORDER BY id')).rows;
  await pool.query(migration('20261127131351_validar_sede_reversion_matricula.sql'));
  await pool.query(migration('20261206094305_validar_sede_reversion_matricula.sql'));

  const adm = await pool.connect();
  const otra = await pool.connect();
  try {
    await adm.query("SET ROLE authenticated; SET erp.rol = 'ADM'");
    await otra.query("SET ROLE authenticated; SET erp.rol = 'ENT'");
    await rechaza(ingreso(otra, 'sin-permiso', 'A', 1), /row-level security/, '42501');
    await otra.query("SET erp.rol = 'ADM'");

    await rechaza(reverso(adm, 'sede-incorrecta', 'B', 10, 'ingreso-a'), /misma sede del ingreso original/);
    await rechaza(reverso(adm, 'sede-nula', null, 10, 'ingreso-a'), /misma sede del ingreso original/);
    await rechaza(reverso(adm, 'sin-vinculo', 'A', 10, null), /debe identificar el ingreso original/);
    await rechaza(reverso(adm, 'sin-ingreso', 'A', 10, 'inexistente'), /No existe el ingreso original/);
    await rechaza(adm.query("UPDATE caja_movimientos SET sede_id = 'B' WHERE id = 'ingreso-a'"), /inmutables/);
    await rechaza(adm.query("UPDATE caja_movimientos SET monto = 4 WHERE id = 'reverso-legado'"), /inmutables/);

    // Dos ingresos distintos pueden revertirse en paralelo, cada uno en su sede.
    await Promise.all([
      reverso(adm, 'parcial-a', 'A', 10, 'ingreso-a'),
      reverso(otra, 'parcial-b', 'B', 30, 'ingreso-b'),
    ]);

    // Dos sesiones compiten por el mismo saldo. Confirmar la primera después de
    // observar que la segunda espera el bloqueo del ingreso original.
    await adm.query('BEGIN');
    await reverso(adm, 'concurrente-a', 'A', 40, 'ingreso-a');
    const segundo = rechaza(reverso(otra, 'concurrente-b', 'A', 30, 'ingreso-a'), /supera el saldo disponible/);
    const limite = Date.now() + 5000;
    let bloqueado = false;
    while (Date.now() < limite && !bloqueado) {
      const { rows: [estado] } = await pool.query('SELECT cardinality(pg_blocking_pids($1)) > 0 AS bloqueado', [otra.processID]);
      bloqueado = estado.bloqueado;
      if (!bloqueado) await new Promise((r) => setTimeout(r, 20));
    }
    await adm.query('COMMIT');
    await segundo;
    assert.ok(bloqueado);
    await reverso(adm, 'resto-a', 'A', 20, 'ingreso-a');

    await rechaza(adm.query("DELETE FROM caja_movimientos WHERE id = 'ingreso-a'"), /ya tiene reversiones/);
    await rechaza(adm.query("DELETE FROM caja_movimientos WHERE id = 'parcial-a'"), /No se puede eliminar una reversión/);

    const { rows } = await adm.query('SELECT * FROM caja_movimientos ORDER BY id');
    assert.deepEqual(rows.filter((row) => originales.some(({ id }) => id === row.id)), originales);
    assert.deepEqual(rows.filter((row) => !originales.some(({ id }) => id === row.id)).map(
      ({ id, sede_id, monto, origen }) => [id, sede_id, monto, origen],
    ), [
      ['concurrente-a', 'A', '40', 'reversion:ingreso-a'],
      ['parcial-a', 'A', '10', 'reversion:ingreso-a'],
      ['parcial-b', 'B', '30', 'reversion:ingreso-b'],
      ['resto-a', 'A', '20', 'reversion:ingreso-a'],
    ]);
    console.log('OK: sede por ingreso, parciales, concurrencia, protección ADM e inmutabilidad');
  } finally {
    await adm.query('ROLLBACK');
    adm.release();
    otra.release();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => pool.end());
