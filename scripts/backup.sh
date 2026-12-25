#!/usr/bin/env bash
# Encrypted backup to a PRIVATE bucket in the same Supabase project (never a public download).
# Needs: SUPABASE_URL, SERVICE_KEY, BACKUP_PASSPHRASE; DUMP_FLAG ("--remote" after supabase link, or
# "--local"). Optional: KEEP_DAYS (default 30), KEEP_MIN (newest copies always kept, default 3).
# Prints only file names and counts, never data or keys.
set -euo pipefail
: "${SUPABASE_URL:?}" "${SERVICE_KEY:?}" "${BACKUP_PASSPHRASE:?}"
[[ ${#BACKUP_PASSPHRASE} -ge 16 ]] || { echo "BACKUP_PASSPHRASE must be at least 16 characters"; exit 1; }
FLAG="${DUMP_FLAG:---remote}"; KEEP_DAYS="${KEEP_DAYS:-30}"; KEEP_MIN="${KEEP_MIN:-3}"
dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
name="backup-$(date -u +%Y%m%dT%H%M%SZ).tgz.gpg"
supabase db dump $FLAG -f "$dir/schema.sql"
supabase db dump $FLAG --data-only -f "$dir/data.sql"
tar czf "$dir/b.tgz" -C "$dir" schema.sql data.sql
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
  --symmetric --cipher-algo AES256 -o "$dir/$name" "$dir/b.tgz"
# Optional second copy outside Supabase: the caller names a folder (OFFSITE_DIR) and publishes it elsewhere.
if [[ -n "${OFFSITE_DIR:-}" ]]; then mkdir -p "$OFFSITE_DIR"; cp "$dir/$name" "$OFFSITE_DIR/$name"; echo "Copied $name to the off-site folder."; fi
auth=(-H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY")
# A private bucket, created once. 400/409 means it already exists.
curl -s -o /dev/null "${auth[@]}" -H 'Content-Type: application/json' -X POST "$SUPABASE_URL/storage/v1/bucket" \
  -d '{"id":"backups","name":"backups","public":false,"file_size_limit":52428800}' || true
# if the bucket already existed, make sure it is private
curl -s -o /dev/null "${auth[@]}" -H 'Content-Type: application/json' -X PUT "$SUPABASE_URL/storage/v1/bucket/backups" -d '{"public":false,"file_size_limit":52428800}' || true
code=$(curl -s -o /dev/null -w '%{http_code}' "${auth[@]}" -H 'Content-Type: application/octet-stream' \
  -X POST "$SUPABASE_URL/storage/v1/object/backups/$name" --data-binary "@$dir/$name")
[[ "$code" == 200 ]] || { echo "upload failed (HTTP $code)"; exit 1; }
echo "Uploaded $name to the private bucket 'backups'."
# Expire old copies: older than KEEP_DAYS, but always keep the newest KEEP_MIN.
list=$(curl -s "${auth[@]}" -H 'Content-Type: application/json' -X POST "$SUPABASE_URL/storage/v1/object/list/backups" \
  -d '{"prefix":"","limit":1000,"sortBy":{"column":"created_at","order":"desc"}}')
old=$(printf '%s' "$list" | node -e '
  const l = JSON.parse(require("fs").readFileSync(0, "utf8")).filter((o) => /^backup-.*\.gpg$/.test(o.name));
  const cut = Date.now() - Number(process.argv[1]) * 864e5;
  console.log(JSON.stringify(l.slice(Number(process.argv[2])).filter((o) => new Date(o.created_at) < cut).map((o) => o.name)));' "$KEEP_DAYS" "$KEEP_MIN")
if [[ "$old" != "[]" ]]; then
  curl -s -o /dev/null "${auth[@]}" -H 'Content-Type: application/json' -X DELETE "$SUPABASE_URL/storage/v1/object/backups" -d "{\"prefixes\":$old}"
  echo "Expired $(printf '%s' "$old" | node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).length)') old backup(s)."
fi
