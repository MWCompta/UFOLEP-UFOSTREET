#!/usr/bin/env bash
# Démarre un PostgreSQL (16 ou plus récent) jetable (127.0.0.1:54329) avec les stubs auth et storage,
# les migrations et le seed. Idempotent : recrée l'instance à chaque appel.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Version la plus récente installée, sauf si PGBIN est fourni.
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)}"
if [ -z "$PGBIN" ] || [ ! -x "$PGBIN/initdb" ]; then
  echo "PostgreSQL introuvable (attendu sous /usr/lib/postgresql/<version>/bin)" >&2
  exit 1
fi
PORT=54329
# pg_cron (archivage automatique, migration 20261228002100) : bibliothèque préchargée exigée.
if [ ! -f "$PGBIN/../lib/pg_cron.so" ]; then
  echo "pg_cron introuvable : installer postgresql-$("$PGBIN/postgres" -V | grep -oE '[0-9]+' | head -n 1)-cron" >&2
  exit 1
fi
DATA="${TEST_PGDATA:-${TMPDIR:-/tmp}/ufolep-pgtest}"

# initdb/postgres refusent de tourner en root : on bascule sur un utilisateur système.
as_pg() { "$@"; }
if [ "$(id -u)" -eq 0 ]; then
  PGUSER_OS="${PG_OS_USER:-postgres}"
  id "$PGUSER_OS" >/dev/null 2>&1 || useradd -m "$PGUSER_OS"
  as_pg() { runuser -u "$PGUSER_OS" -- "$@"; }
fi

if [ -f "$DATA/postmaster.pid" ]; then
  as_pg "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true
fi
[ -n "$DATA" ] && [ "$DATA" != "/" ] && [ "${DATA##*/}" = "ufolep-pgtest" ] || { echo "Refus de supprimer $DATA" >&2; exit 1; }
rm -rf "$DATA"
mkdir -p "$DATA"
[ "$(id -u)" -eq 0 ] && chown "$PGUSER_OS" "$DATA"
chmod 700 "$DATA"

as_pg "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$DATA" -w -l "$DATA/server.log" \
  -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=$DATA -c fsync=off -c shared_preload_libraries=pg_cron -c cron.database_name=postgres -c cron.launch_active_jobs=off" start >/dev/null

PSQL=(psql -X -q -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1)

"${PSQL[@]}" -f "$ROOT/supabase/test-support/auth-stub.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test-support/storage-stub.sql"
shopt -s nullglob
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "migration: $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
if [ -f "$ROOT/supabase/seed.sql" ]; then
  echo "seed: supabase/seed.sql"
  "${PSQL[@]}" -f "$ROOT/supabase/seed.sql"
fi
echo "PostgreSQL de test prêt sur 127.0.0.1:$PORT"
