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
# Ensayo parcial de puente sobre filas sintéticas, siempre revertido.
{
  printf 'BEGIN;\n'
  cat "$root/qa/supabase-local/sitiosw-fixture.sql"
  cat "$root/qa/supabase-local/sitiosw-puente-experimental.sql"
  cat "$root/qa/supabase-local/sitiosw-puente-aserciones.sql"
  printf '\nROLLBACK;\n'
} | docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q
echo "Puente experimental: distribución y día validados en datos sintéticos."
# El puente debe rechazar una diferencia entre Caja y la matrícula.
if {
  printf 'BEGIN;\n'
  cat "$root/qa/supabase-local/sitiosw-fixture.sql"
  printf "UPDATE public.caja_movimientos SET monto=174 WHERE id='CAJA-PRUEBA';\n"
  cat "$root/qa/supabase-local/sitiosw-puente-experimental.sql"
  printf '\nROLLBACK;\n'
} | docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q > "$stack/guard.log" 2>&1; then
  echo "El puente aceptó una diferencia financiera." >&2
  exit 1
fi
grep -q 'Caja y matrícula requieren conciliación manual' "$stack/guard.log" || { cat "$stack/guard.log"; exit 1; }
echo "Puente experimental: diferencia financiera rechazada."
docker exec "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -Atc "SELECT 'horarios.dia_semana=' || data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='horarios' AND column_name='dia_semana'"
ok=0
failed=0
summary="$stack/resultados.md"
printf '# Compatibilidad individual con estructura SITIOSW\n\nCada archivo se ejecuta por separado y se revierte. Las dependencias entre migraciones aún no se aplican. Este resultado no certifica una actualización completa.\n\n| Migración | Resultado |\n|---|---|\n' > "$summary"
for file in "$root"/supabase/migrations/*.sql; do
  name=${file##*/}
  # Las migraciones no pueden cerrar la transacción de la prueba.
  if grep -Eiq '^[[:space:]]*(COMMIT|ROLLBACK|START TRANSACTION|END TRANSACTION)[[:space:]]*;' "$file"; then
    printf '| %s | Revisión manual de transacción |\n' "$name" >> "$summary"
    failed=$((failed+1))
    continue
  fi
  if { printf 'BEGIN;\n'; cat "$file"; printf '\n;\nROLLBACK;\n'; } | docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q > "$stack/probe.log" 2>&1; then
    ok=$((ok+1))
    printf '| %s | Compatible individualmente |\n' "$name" >> "$summary"
  else
    failed=$((failed+1))
    printf '| %s | Requiere revisión |\n' "$name" >> "$summary"
    echo "$name: $(grep -m1 'ERROR:' "$stack/probe.log" || echo 'fallo de ejecución')"
  fi
done
printf '\nCompatibles individualmente: %s. Requieren revisión: %s.\n' "$ok" "$failed" >> "$summary"
cat "$summary" >> "${GITHUB_STEP_SUMMARY:?}"
echo "Compatibles individualmente: $ok. Requieren revisión: $failed."
