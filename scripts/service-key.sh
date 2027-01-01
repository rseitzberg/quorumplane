#!/usr/bin/env bash
# Prints a server key that works for the project in $1 (needs SUPABASE_ACCESS_TOKEN). New secret keys are tried first,
# then the old service_role key, which Supabase is retiring and which may be switched off. Each key is tried against
# storage before it is used, so a switched-off or hidden key is never picked. Prints nothing else to standard output.
set -euo pipefail
ref=${1:?project ref}
[[ "$ref" =~ ^[a-z0-9]{20}$ ]] || { echo "unexpected project ref" >&2; exit 1; }
keys=$(supabase projects api-keys --project-ref "$ref" --reveal -o json 2>/dev/null) \
  || keys=$(supabase projects api-keys --project-ref "$ref" -o json)
candidates=$(printf '%s' "$keys" | node -e '
  const k = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const list = [...k.filter((x) => x.type === "secret"), ...k.filter((x) => x.name === "service_role")];
  for (const x of list) if (/^[A-Za-z0-9._-]+$/.test(x.api_key || "")) console.log(x.api_key);')
for key in $candidates; do
  echo "::add-mask::$key" >&2
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$ref.supabase.co/storage/v1/bucket" -H "apikey: $key" -H "Authorization: Bearer $key" || true)
  if [ "$code" = 200 ]; then printf '%s\n' "$key"; exit 0; fi
done
echo "No server key worked for this project." >&2
exit 1
