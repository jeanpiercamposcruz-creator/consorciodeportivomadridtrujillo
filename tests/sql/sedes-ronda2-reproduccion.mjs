import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const { Pool } = createRequire(import.meta.url)('pg');
const url = new URL(process.env.ERP_SQL_TEST_URL || '');
if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '54322') {
  throw new Error('La reproducción Ronda 2 solo se ejecuta contra Supabase local en 127.0.0.1:54322.');
}
const pool = new Pool({ connectionString: url.toString(), connectionTimeoutMillis: 10_000, statement_timeout: 20_000, lock_timeout: 10_000 });
const beforeMigration = readFileSync(new URL('../../supabase/migrations/20261126224035_normalizar_validacion_rango_contrato_alquiler.sql', import.meta.url), 'utf8');
const suffix = randomUUID();
const sede = 'QA-R2-' + suffix;
const contratos = ['QA-R2-A-' + suffix, 'QA-R2-B-' + suffix, 'QA-R2-C-' + suffix];
const code = [...suffix.replaceAll('-', '').slice(0, 3)].map((x) => String.fromCharCode(65 + Number.parseInt(x, 16))).join('');

try {
  const today = (await pool.query('SELECT current_date::text AS d')).rows[0].d;
  await pool.query('BEGIN');
  // Reproduce el trigger anterior en la transacción de prueba. El ROLLBACK
  // restaura automáticamente la función final ya aplicada por Supabase CLI.
  await pool.query(beforeMigration);
  await pool.query(
    "INSERT INTO public.sedes(id,nombre,codigo_corto,estado,costo_mensual) VALUES ($1,'QA reproducción Ronda 2',$2,'Activo',10)",
    [sede, code],
  );
  await pool.query(
    `INSERT INTO public.contratos_alquiler(id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
     VALUES ($1,$3,$4::date - 10,$4::date + 10,100,false),
            ($2,$3,$4::date - 5,$4::date + 15,120,false)`,
    [contratos[0], contratos[1], sede, today],
  );
  await pool.query(
    `INSERT INTO public.contratos_alquiler(id,sede_id,fecha_inicio,fecha_fin,monto_mensual,vigente)
     VALUES ($1,$2,$3::date - 2,$3::date + 2,120,true)`,
    [contratos[2], sede, today],
  );
  const overlap = await pool.query('SELECT count(*)::int AS n FROM public.contratos_alquiler WHERE sede_id=$1 AND vigente=false', [sede]);
  assert.equal(overlap.rows[0].n, 2, 'La reproducción debe confirmar que el esquema previo acepta dos contratos históricos solapados.');
  const amounts = await pool.query(`
    SELECT s.costo_mensual AS dashboard_gerencial_anterior,
           (SELECT c.monto_mensual FROM public.contratos_alquiler c
             WHERE c.sede_id=s.id AND c.vigente AND current_date BETWEEN c.fecha_inicio AND c.fecha_fin
             LIMIT 1) AS contrato_vigente
      FROM public.sedes s WHERE s.id=$1`, [sede]);
  assert.equal(Number(amounts.rows[0].dashboard_gerencial_anterior), 10);
  assert.equal(Number(amounts.rows[0].contrato_vigente), 120);
  console.log('REPRODUCIDO: PostgreSQL aceptó dos contratos históricos solapados (vigente=false).');
  console.log('REPRODUCIDO: el valor directo de sedes para Dashboard Gerencial es S/ 10 frente a S/ 120 contractual.');
  await pool.query('ROLLBACK');
  const leftovers = await pool.query('SELECT count(*)::int AS n FROM public.sedes WHERE id=$1', [sede]);
  assert.equal(leftovers.rows[0].n, 0, 'El rollback de reproducción debe dejar cero residuos.');
  console.log('OK: rollback de reproducción comprobado; cero residuos.');
} finally {
  await pool.end();
}
