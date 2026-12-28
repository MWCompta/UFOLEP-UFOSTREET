# À sourcer dans une étape GitHub Actions (bash) : lit SUPABASE_DB_URL et exporte PGHOST, PGPORT,
# PGUSER, PGPASSWORD, PGDATABASE et PGSSLMODE pour psql / pg_dump. L'adresse complète n'est jamais
# passée en argument (elle n'apparaît donc pas dans les messages d'erreur) et chaque morceau est
# masqué dans les journaux (« ::add-mask:: »), dépôt public oblige.
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "::error::Secret SUPABASE_DB_URL absent (voir docs/deploiement.md, « Secrets GitHub »)." >&2
  return 1 2>/dev/null || exit 1
fi
eval "$(python3 -I - <<'PY'
import os, shlex
from urllib.parse import parse_qs, unquote, urlsplit

u = urlsplit(os.environ["SUPABASE_DB_URL"])
if u.scheme not in ("postgres", "postgresql") or not u.hostname:
    print("echo '::error::SUPABASE_DB_URL doit commencer par postgresql://' >&2; false")
    raise SystemExit
values = {
    "PGHOST": u.hostname,
    "PGPORT": str(u.port or 5432),
    "PGUSER": unquote(u.username or "postgres"),
    "PGPASSWORD": unquote(u.password or ""),
    "PGDATABASE": unquote(u.path.lstrip("/")) or "postgres",
    "PGSSLMODE": parse_qs(u.query).get("sslmode", ["require"])[0],
}
for key in ("PGHOST", "PGUSER", "PGPASSWORD"):
    # « postgres » seul n'est pas secret : le masquer brouillerait tout le journal.
    if values[key] and values[key] != "postgres":
        print("echo " + shlex.quote("::add-mask::" + values[key]))
for key, value in values.items():
    print(f"export {key}={shlex.quote(value)}")
PY
)"
