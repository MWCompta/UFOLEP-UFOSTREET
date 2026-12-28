#!/usr/bin/env bash
# Envoi et rotation des sauvegardes dans le bucket privé « backups » (API Storage de Supabase).
#   backup-storage.sh upload <fichier> <nom>   envoie (ou remplace) <nom> dans le bucket
#   backup-storage.sh prune <jours>            efface les AAAA-MM-JJ.dump de plus de <jours> jours
# Variables : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (secrets GitHub). Aucune réponse de l'API
# n'est affichée : seulement les codes HTTP et les noms de fichiers.
set -euo pipefail

: "${SUPABASE_URL:?SUPABASE_URL manquant}"
: "${SUPABASE_SERVICE_ROLE_KEY:?SUPABASE_SERVICE_ROLE_KEY manquant}"
BUCKET="${BACKUP_BUCKET:-backups}"
API="${SUPABASE_URL%/}/storage/v1"
# Clé de service en en-tête (fichier temporaire lu par curl) : elle ne passe pas en argument.
HEADERS="$(mktemp)"
trap 'rm -f "$HEADERS"' EXIT
printf 'apikey: %s\nAuthorization: Bearer %s\n' "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY" > "$HEADERS"

# call <méthode> <chemin> <fichier-réponse> [options curl…] : affiche le code HTTP.
call() {
  local method="$1" path="$2" out="$3"
  shift 3
  curl -sS --retry 3 --retry-all-errors --max-time 600 -X "$method" -H @"$HEADERS" \
    -o "$out" -w '%{http_code}' "$@" "$API/$path"
}

upload() {
  local file="$1" name="$2" code
  code="$(call POST "object/$BUCKET/$name" /dev/null -H 'Content-Type: application/octet-stream' \
    -H 'x-upsert: true' --data-binary @"$file")"
  if [ "$code" != 200 ]; then
    echo "::error::Envoi de la sauvegarde refusé par Supabase Storage (HTTP $code)." >&2
    return 1
  fi
  echo "Sauvegarde envoyée : $BUCKET/$name ($(du -h "$file" | cut -f1))."
}

prune() {
  local days="$1" cutoff listing code old
  cutoff="$(date -u -d "-$days days" +%F)"
  listing="$(mktemp)"
  code="$(call POST "object/list/$BUCKET" "$listing" -H 'Content-Type: application/json' \
    --data '{"prefix":"","limit":1000,"offset":0,"sortBy":{"column":"name","order":"asc"}}')"
  if [ "$code" != 200 ]; then
    rm -f "$listing"
    echo "::error::Liste des sauvegardes refusée par Supabase Storage (HTTP $code)." >&2
    return 1
  fi
  # Noms AAAA-MM-JJ.dump antérieurs à la date limite (comparaison de chaînes = ordre des dates).
  old="$(jq -c --arg cutoff "$cutoff" \
    '[.[].name | select(test("^[0-9]{4}-[0-9]{2}-[0-9]{2}\\.dump$")) | select(.[0:10] < $cutoff)]' "$listing")"
  rm -f "$listing"
  if [ "$old" = "[]" ]; then
    echo "Aucune sauvegarde de plus de $days jours (avant le $cutoff)."
    return 0
  fi
  code="$(call DELETE "object/$BUCKET" /dev/null -H 'Content-Type: application/json' \
    --data "$(jq -c '{prefixes: .}' <<<"$old")")"
  if [ "$code" != 200 ]; then
    echo "::error::Effacement des anciennes sauvegardes refusé par Supabase Storage (HTTP $code)." >&2
    return 1
  fi
  echo "Sauvegardes effacées (avant le $cutoff) : $(jq -r 'join(", ")' <<<"$old")."
}

case "${1:-}" in
  upload) upload "$2" "$3" ;;
  prune) prune "$2" ;;
  *) echo "Usage : $0 upload <fichier> <nom> | prune <jours>" >&2; exit 2 ;;
esac
