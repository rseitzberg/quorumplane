#!/usr/bin/env bash
# Restores an encrypted backup made by backup.sh into the database at DB_URL (use an empty or
# throwaway database first). Needs SUPABASE_URL, SERVICE_KEY, BACKUP_PASSPHRASE, DB_URL and the
# backup's file name as the first argument. Prints only counts.
set -euo pipefail
: "${SUPABASE_URL:?}" "${SERVICE_KEY:?}" "${BACKUP_PASSPHRASE:?}" "${DB_URL:?}"
name="${1:?backup file name}"
dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
curl -sf -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  "$SUPABASE_URL/storage/v1/object/backups/$name" -o "$dir/b.gpg"
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 -d -o "$dir/b.tgz" "$dir/b.gpg"
tar xzf "$dir/b.tgz" -C "$dir"
psql "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$dir/schema.sql" -f "$dir/data.sql" > /dev/null
echo "Restored $name."
