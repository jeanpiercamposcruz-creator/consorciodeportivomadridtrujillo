#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
root=$(cd "$(dirname "$0")/../.." && pwd)
# Esta salida es la propuesta de migración completa, sin datos de prueba.
# Ejecutar dentro de una transacción única. No contiene BEGIN/COMMIT internos.
printf '%s\n' '-- Transición SITIOSW: preparación de estructura y 130 migraciones auditadas.' 'SET LOCAL lock_timeout = '\''5s'\'';'
cat "$root/qa/supabase-local/sitiosw-puente-experimental.sql"
printf '\n'
cat "$root/qa/supabase-local/sitiosw-politicas.sql"
printf '\n'
for file in "$root"/supabase/migrations/*.sql; do
  printf '\n-- %s\n' "${file##*/}"
  sed -E '/^[[:space:]]*(BEGIN|COMMIT)[[:space:]]*;[[:space:]]*$/Id' "$file"
  printf '\n;\n'
done
printf '\n-- Validaciones finales de seguridad\n'
cat "$root/deployment/sitiosw/verify-transition.sql"
