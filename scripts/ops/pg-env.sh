# À sourcer dans une étape GitHub Actions (bash) : lit SUPABASE_DB_URL et exporte PGHOST, PGPORT,
# PGUSER, PGPASSWORD, PGDATABASE et PGSSLMODE pour psql / pg_dump. L'adresse complète n'est jamais
# passée en argument (elle n'apparaît donc pas dans les messages d'erreur) et chaque morceau est
# masqué dans les journaux (« ::add-mask:: »), dépôt public oblige. Chaîne illisible : message
# générique (scripts/ops/pg-url.py) et échec de l'étape.
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "::error::Secret SUPABASE_DB_URL absent (voir docs/deploiement.md, « Secrets GitHub »)." >&2
  return 1 2>/dev/null || exit 1
fi
if ! __pg_env="$(python3 -I "$(dirname "${BASH_SOURCE[0]}")/pg-url.py" env SUPABASE_DB_URL)"; then
  unset __pg_env
  return 1 2>/dev/null || exit 1
fi
eval "$__pg_env"
unset __pg_env
