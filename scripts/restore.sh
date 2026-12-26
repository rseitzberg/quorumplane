#!/usr/bin/env bash
# Restores an encrypted backup made by backup.sh into the database at DB_URL (use an empty or
# throwaway database first). Needs BACKUP_PASSPHRASE, DB_URL and the backup as the first argument:
#   * the path of a backup file you already have on this computer (for example one taken from the private
#     off-site backup repository, or downloaded from the old project's "backups" bucket), or
#   * the name of a file in the "backups" bucket of the project at SUPABASE_URL (then SUPABASE_URL and SERVICE_KEY are needed too).
# Prints only counts.
set -euo pipefail
: "${BACKUP_PASSPHRASE:?}" "${DB_URL:?}"
name="${1:?backup file path or name}"
dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
if [[ -f "$name" ]]; then
  cp "$name" "$dir/b.gpg"; name="$(basename "$name")"
else
  : "${SUPABASE_URL:?}" "${SERVICE_KEY:?}"
  curl -sf -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
    "$SUPABASE_URL/storage/v1/object/backups/$name" -o "$dir/b.gpg"
fi
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 -d -o "$dir/b.tgz" "$dir/b.gpg"
tar xzf "$dir/b.tgz" -C "$dir"
# Storage rows (buckets and file records) are left out: the new project already has the "backups" bucket
# holding this very file, and the restore would otherwise stop on a duplicate.
awk '/^INSERT INTO "storage"\./ { skip = 1 } !skip { print } skip && /;[[:space:]]*$/ { skip = 0 }' "$dir/data.sql" > "$dir/data-app.sql"
psql "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$dir/schema.sql" -f "$dir/data-app.sql" > /dev/null
echo "Restored $name."
