#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || { echo "Solo GitHub Actions con Supabase efímero" >&2; exit 1; }
root=$(cd "$(dirname "$0")/../.." && pwd)
stack=$(mktemp -d)
project="erp-integracion-local-${stack##*.}"
project=${project,,}
log="$stack/erp.log"
app_pid=
functions_pid=
started=false
cleanup() {
  local resultado=$?
  if [[ "$resultado" -ne 0 && "$started" == true ]]; then
    docker inspect --format 'Postgres OOMKilled={{.State.OOMKilled}} Estado={{.State.Status}}' "supabase_db_$project" 2>/dev/null || true
    docker logs --tail 25 "supabase_db_$project" 2>&1 || true
  fi
  if [[ "$resultado" -ne 0 && -f "$stack/functions.log" ]]; then tail -80 "$stack/functions.log"; fi
  if [[ -n "$functions_pid" ]]; then kill "$functions_pid" 2>/dev/null || true; fi
  if [[ -n "$app_pid" ]]; then kill "$app_pid" 2>/dev/null || true; fi
  if [[ "$started" == true ]]; then
    supabase --workdir "$stack" stop --project-id "$project" --no-backup >/dev/null || true
  fi
  rm -rf -- "$stack"
}
trap cleanup EXIT

docker info --format '{{.ServerVersion}}'
mkdir -p "$stack/supabase/migrations"
sed "s/^project_id = .*/project_id = \"$project\"/" "$root/qa/supabase-local/config.toml" > "$stack/supabase/config.toml"
cp "$root/qa/supabase-local/baseline.sql" "$stack/supabase/migrations/20261125000000_local_baseline.sql"
cp "$root"/supabase/migrations/*.sql "$stack/supabase/migrations/"
cp "$root/qa/supabase-local/caja-legacy.sql" "$stack/supabase/migrations/20261206175959_fixture_caja_legacy.sql"
cp -r "$root/supabase/functions" "$stack/supabase/functions"
cp "$root/qa/supabase-local/seed.sql" "$stack/supabase/seed.sql"

# Docker Hub es accesible tanto en los runners como en el entorno Cloud.
export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io
started=true
supabase --workdir "$stack" start -x studio,mailpit,imgproxy,postgres-meta,edge-runtime,logflare,vector,supavisor,realtime > "$stack/start.log" 2>&1 || {
  tail -100 "$stack/start.log"
  exit 1
}
supabase --workdir "$stack" functions serve > "$stack/functions.log" 2>&1 &
functions_pid=$!
supabase --workdir "$stack" status -o json > "$stack/status.json"
export ERP_LOCAL_STATUS="$stack/status.json"
export ERP_URL=http://127.0.0.1:3102
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export NEXT_PUBLIC_SUPABASE_ANON_KEY
NEXT_PUBLIC_SUPABASE_ANON_KEY=$(node -p 'require(process.argv[1]).ANON_KEY' "$stack/status.json")
export ERP_USER=adm@integracion.invalid
export ERP_SECOND_ADM=adm2@integracion.invalid
export ERP_PASSWORD
ERP_PASSWORD=$(node -p 'require("node:crypto").randomBytes(24).toString("hex")')
user_ids=$(node --input-type=module - "$stack/status.json" <<'NODE'
import { readFileSync } from 'node:fs';
const status = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const expected = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (new URL(status.API_URL).port !== '54321' || !['localhost', '127.0.0.1'].includes(new URL(status.API_URL).hostname)) {
  throw new Error('Supabase CLI no presentó una API de loopback en el puerto esperado.');
}
const cuentas = [[process.env.ERP_USER, 'ADM'], [process.env.ERP_SECOND_ADM, 'ADM'], ['rec@integracion.invalid', 'REC'], ['ent@integracion.invalid', 'ENT']];
const users = await Promise.all(cuentas.map(async ([email, rol]) => {
  const response = await fetch(expected + '/auth/v1/admin/users', {
    method: 'POST',
    headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: 'Bearer ' + status.SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: process.env.ERP_PASSWORD, email_confirm: true, user_metadata: { rol } }),
  });
  if (!response.ok) throw new Error('Alta de cuenta sintética: HTTP ' + response.status);
  const { id } = await response.json();
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Identificador de cuenta sintética inválido.');
  return id;
}));
console.log(users.join('\n'));
NODE
)
mapfile -t user_ids <<< "$user_ids"
docker exec -i "supabase_db_$project" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -v adm="${user_ids[0]}" -v adm2="${user_ids[1]}" -v rec="${user_ids[2]}" -v ent="${user_ids[3]}" <<'SQL'
INSERT INTO public.perfiles (user_id, rol) VALUES (:'adm'::uuid, 'ADM'), (:'adm2'::uuid, 'ADM');
-- Las identidades no administrativas son perfiles históricos sintéticos del
-- PostgreSQL efímero. Solo este fixture omite el guard que bloquea altas reales.
ALTER TABLE public.perfiles DISABLE TRIGGER trg_perfiles_solo_admin;
INSERT INTO public.perfiles (user_id, rol) VALUES (:'rec'::uuid, 'REC'), (:'ent'::uuid, 'ENT');
ALTER TABLE public.perfiles ENABLE TRIGGER trg_perfiles_solo_admin;
SELECT count(*) AS migraciones_aplicadas FROM supabase_migrations.schema_migrations;
SQL

if [[ "${ERP_ONLY_AUTH:-false}" == true ]]; then
  cd "$root"
  npx playwright test --config playwright.local.config.ts qa/supabase-local/autorizacion-asistencias.spec.ts
  exit
fi

docker exec "supabase_db_$project" createdb -U postgres erp_reversiones_test
npm install --prefix "$stack/sql-deps" --no-package-lock --ignore-scripts pg@8.16.3
export NODE_PATH="$stack/sql-deps/node_modules"
echo "SQL regresión: reversiones-matricula"
NODE_PATH="$stack/sql-deps/node_modules" \
  ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/erp_reversiones_test \
  node "$root/tests/sql/reversiones-matricula.mjs"
docker exec "supabase_db_$project" psql -U postgres -d erp_reversiones_test -v ON_ERROR_STOP=1 \
  -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
echo "Regresión numérica aislada: entrenadores, sedes y meses consecutivos"
node --test "$root/tests/unit/proyeccion-saldos-planilla.test.mjs"
echo "SQL regresión: asistencias-integridad"
NODE_PATH="$stack/sql-deps/node_modules" \
  ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/erp_reversiones_test \
  node "$root/tests/sql/asistencias-integridad.mjs"
docker exec "supabase_db_$project" createdb -U postgres indumentaria_integridad_test
echo "SQL regresión: indumentaria-integridad"
NODE_PATH="$stack/sql-deps/node_modules" \
  ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/indumentaria_integridad_test \
  node "$root/tests/sql/indumentaria-integridad.mjs"
docker exec "supabase_db_$project" createdb -U postgres indumentaria_ronda3a_test
echo "SQL regresión: indumentaria-ronda3a"
timeout --signal=TERM --kill-after=5s 120s env \
  NODE_PATH="$stack/sql-deps/node_modules" \
  ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/indumentaria_ronda3a_test \
  node "$root/tests/sql/indumentaria-ronda3a.mjs"
echo "SQL regresión: sedes-alquileres"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/sedes-alquileres.mjs"
echo "SQL reproducción: sedes-ronda2"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/sedes-ronda2-reproduccion.mjs"
echo "SQL regresión: horarios-categorias"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/horarios-categorias.mjs"
echo "SQL concurrencia: horarios-ronda3a"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/horarios-ronda3a.mjs"
echo "SQL regresión: personal-planillas"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/personal-planillas.mjs"
echo "SQL concurrencia real de planillas: dos ADM"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/personal-planillas-concurrencia.mjs"
echo "SQL regresión: dashboard-gerencial, Auth/RLS y conciliación multisede/global"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/dashboard-gerencial.mjs"
echo "SQL concurrencia: personal"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/personal-concurrencia.mjs"
echo "SQL integridad histórica: personal"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/personal-historico.mjs"

echo "SQL preregistro público"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/preregistro-publico.mjs"

echo "SQL gestión ADM/concurrencia/idempotencia: preregistro"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/tests/sql/preregistro-gestion.mjs"

echo "HTTP Edge/Storage: preregistro público real"
ERP_LOCAL_STATUS="$stack/status.json" NODE_PATH="$stack/sql-deps/node_modules" node "$root/qa/supabase-local/preregistro-http.mjs"

echo "Fixture integral de cierre del Dashboard"
ERP_SQL_TEST_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  NODE_PATH="$stack/sql-deps/node_modules" node "$root/qa/supabase-local/dashboard-cierre-fixture.mjs"

cd "$root"
echo "Build Next.js"
npm run build
node_modules/.bin/next start --hostname 127.0.0.1 --port 3102 > "$log" 2>&1 &
app_pid=$!
for intento in {1..40}; do
  if curl -fsS "$ERP_URL" -o /dev/null; then break; fi
  sleep 1
done
curl -fsS "$ERP_URL" -o /dev/null || { cat "$log"; exit 1; }
echo "Playwright: regresión completa"
npx playwright test --config playwright.local.config.ts

echo "Verificación final de residuos de pre-registro"
docker exec -i "supabase_db_$project" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.preregistros)
 OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='documentos' AND name LIKE 'preregistro/%')
 OR EXISTS(SELECT 1 FROM private.documentos_confirmados WHERE ruta LIKE 'preregistro/%')
 OR EXISTS(SELECT 1 FROM public.alumnos WHERE id LIKE 'QA-PRE-R2-%' OR dni IN ('81820001','81820002','81820003'))
 THEN RAISE EXCEPTION 'Residuos de pre-registro'; END IF;
 RAISE NOTICE 'PREREGISTRO_FINAL_RESIDUOS 0';
END $$;
SQL
