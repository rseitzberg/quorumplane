#!/usr/bin/env bash
# Run a command, retrying a few times when it fails. Used for steps that call Supabase's hosted
# services (link, function deploy), which sometimes answer with a temporary 502 Bad Gateway.
# Only use it on steps that are safe to repeat. Usage: scripts/retry.sh supabase link --project-ref "$REF"
set -u
max=4; delay=15
for attempt in $(seq 1 "$max"); do
  "$@"; code=$?
  if [ "$code" -eq 0 ]; then exit 0; fi
  if [ "$attempt" -lt "$max" ]; then
    echo "Attempt $attempt of $max failed (exit $code). Waiting ${delay}s, then trying again."
    sleep "$delay"; delay=$((delay * 2))
  else
    echo "Attempt $attempt of $max failed (exit $code). Giving up."
    exit "$code"
  fi
done
