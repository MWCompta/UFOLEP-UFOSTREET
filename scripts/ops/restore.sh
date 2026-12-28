#!/usr/bin/env bash
# Restaure une sauvegarde AAAA-MM-JJ.dump (workflow « Sauvegarde ») dans la base visée par DB_URL.
#   DB_URL='postgresql://…' bash scripts/ops/restore.sh <chemin/AAAA-MM-JJ.dump>
# Remplace TOUTES les données du schéma public et les comptes (auth.users, auth.identities) par
# ceux de la copie, en une seule transaction : en cas d'erreur, la base n'est pas modifiée.
# La structure de la base doit déjà être en place (pnpm supabase db push).
# Outils : pg_restore et psql de la version de la production (supabase/config.jsonc,
# db.major_version) s'ils sont installés, sinon l'image Docker officielle postgres:<version>.
# Voir docs/deploiement.md, « Sauvegardes et restauration ».
set -euo pipefail

DUMP="${1:-}"
if [ -z "$DUMP" ] || [ ! -f "$DUMP" ]; then
  echo "Usage : DB_URL='postgresql://…' bash scripts/ops/restore.sh <chemin/AAAA-MM-JJ.dump>" >&2
  exit 2
fi
if [ -z "${DB_URL:-}" ]; then
  echo "Variable DB_URL manquante : chaîne de connexion « Session pooler » du projet visé." >&2
  exit 2
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MAJOR="$(grep -oE '"major_version"[[:space:]]*:[[:space:]]*[0-9]+' "$ROOT/supabase/config.jsonc" | grep -oE '[0-9]+$' | head -n 1)"
DUMP_DIR="$(cd "$(dirname "$DUMP")" && pwd)"
DUMP_NAME="$(basename "$DUMP")"
# Projet de production (référence publique, déjà dans .github/workflows/deploy.yml).
PROD_REF="arzaaffnwzaxrkzmnkti"
# Hôte, port et référence du projet (jamais le mot de passe) ; chaîne illisible : arrêt.
DESCRIPTION="$(python3 -I "$HERE/pg-url.py" describe DB_URL)" || exit 1
TARGET="${DESCRIPTION% *}"
REF="${DESCRIPTION##* }"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if command -v pg_restore >/dev/null && pg_restore --version | grep -qE " $MAJOR\.[0-9]+" && command -v psql >/dev/null; then
  pg() { local tool="$1"; shift; "$tool" "$@"; }
  DUMP_PATH="$DUMP_DIR/$DUMP_NAME"
  SQL_PATH="$WORK/restauration.sql"
else
  command -v docker >/dev/null || { echo "Installer Docker (ou PostgreSQL $MAJOR) pour restaurer." >&2; exit 1; }
  NET=()
  case "$TARGET" in 127.0.0.1:* | localhost:*) NET=(--network host) ;; esac
  pg() {
    docker run --rm -i "${NET[@]}" -e DB_URL -v "$DUMP_DIR":/copie:ro -v "$WORK":/travail \
      "postgres:$MAJOR" "$@"
  }
  DUMP_PATH="/copie/$DUMP_NAME"
  SQL_PATH="/travail/restauration.sql"
fi

echo "Base visée : $TARGET, projet ${REF:-(référence inconnue)}"
echo "Copie : $DUMP_NAME"
echo "Toutes les données de cette base (tournois, inscriptions, comptes) seront remplacées par celles de la copie."
if [ "$REF" = "$PROD_REF" ]; then
  echo "ATTENTION : c'est la base de PRODUCTION (le site en ligne)."
  read -r -p "Tapez la référence du projet ($PROD_REF) pour continuer : " answer
  [ "$answer" = "$PROD_REF" ] || { echo "Abandon : rien n'a été modifié."; exit 1; }
else
  read -r -p "Tapez RESTAURER pour continuer : " answer
  [ "$answer" = RESTAURER ] || { echo "Abandon : rien n'a été modifié."; exit 1; }
fi

# 1. Script complet préparé d'avance : si la copie est illisible, rien n'est envoyé.
{
  cat "$HERE/restore-wipe.sql"
  pg pg_restore --data-only --schema=auth --table=users --table=identities --file=- "$DUMP_PATH"
  pg pg_restore --data-only --schema=public --file=- "$DUMP_PATH"
} > "$WORK/restauration.sql"

# 2. Une seule transaction : tout ou rien.
pg psql "$DB_URL" -X -q --single-transaction -v ON_ERROR_STOP=1 -f "$SQL_PATH" > /dev/null
echo "Restauration terminée."
