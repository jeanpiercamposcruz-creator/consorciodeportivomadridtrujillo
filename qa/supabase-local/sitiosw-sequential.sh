#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || { echo "Solo GitHub Actions con base efímera" >&2; exit 1; }
root=$(cd "$(dirname "$0")/../.." && pwd)
stack=$(mktemp -d)
project="erp-preflight-${stack##*.}"
project=${project,,}
cleanup() {
  supabase --workdir "$stack" stop --project-id "$project" --no-backup >/dev/null 2>&1 || true
  rm -rf -- "$stack"
}
trap cleanup EXIT
mkdir -p "$stack/supabase"
cat > "$stack/supabase/config.toml" <<CONFIG
project_id = "$project"
[api]
port = 54321
[db]
port = 54322
major_version = 17
[db.seed]
enabled = false
CONFIG
export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io
supabase --workdir "$stack" start -x studio,mailpit,imgproxy,postgres-meta,edge-runtime,logflare,vector,supavisor,realtime
db="supabase_db_$project"
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$root/qa/supabase-local/sitiosw-schema.sql"
# Simular la actualización de una base existente, incluyendo una matrícula,
# dos cuotas y un ingreso sintéticos. No se conecta a ningún proyecto remoto.
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$root/qa/supabase-local/sitiosw-fixture.sql"
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q -1 < "$root/qa/supabase-local/sitiosw-puente-experimental.sql"
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q -1 < "$root/qa/supabase-local/sitiosw-politicas.sql"
ok=0
failed=0
for file in "$root"/supabase/migrations/*.sql; do
  name=${file##*/}
  # Los originales pueden incluir BEGIN/COMMIT externos; psql -1 controla
  # la transacción de cada archivo del ensayo.
  if { sed -E '/^[[:space:]]*(BEGIN|COMMIT)[[:space:]]*;[[:space:]]*$/Id' "$file"; printf '\n;\n'; } | docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q -1 -f - > "$stack/probe.log" 2>&1; then
    ok=$((ok+1))
    echo "OK $name"
  else
    failed=$((failed+1))
    echo "ERROR $name: $(grep -m1 'ERROR:' "$stack/probe.log" || cat "$stack/probe.log")"
  fi
done
echo "SECUENCIA: $ok aplicadas; $failed pendientes"
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$root/qa/supabase-local/sitiosw-puente-aserciones.sql"
test "$failed" -eq 0
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND 'anon'=ANY(roles) AND cmd IN ('INSERT','ALL')) THEN
    RAISE EXCEPTION 'Quedó una política de subida anónima directa';
  END IF;
  IF has_table_privilege('anon','public.preregistros','INSERT') OR has_table_privilege('anon','public.alumnos','SELECT') OR has_table_privilege('authenticated','public.alumnos','TRUNCATE') THEN
    RAISE EXCEPTION 'Permisos históricos incompatibles con la auditoría';
  END IF;
  IF to_regprocedure('public.preregistro_catalogo()') IS NULL THEN
    RAISE EXCEPTION 'Falta el catálogo público seguro';
  END IF;
END $$;
SQL
echo 'Secuencia validada: cuotas, horario, permisos y catálogo.'
