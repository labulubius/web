#!/usr/bin/env bash
set -euo pipefail

cf_api="${CF_API_BIN:-$HOME/.local/bin/cf-labulubius-api}"
zone_id="${CF_ZONE_ID:-55d3ac5044a0df2bab4bb8dca645179b}"
main_origin="${MAIN_ORIGIN:-https://labulubius.com}"

if [[ ! -x "$cf_api" ]]; then
  echo "cf-labulubius-api not found at $cf_api (run this helper on macmini)." >&2
  exit 1
fi

payload=$(cat <<JSON
{"files":[{"url":"${main_origin}/","headers":{"Accept":"text/html"}},{"url":"${main_origin}/about","headers":{"Accept":"text/html"}},{"url":"${main_origin}/nav","headers":{"Accept":"text/html"}}]}
JSON
)

resp=$(printf "%s" "$payload" | "$cf_api" POST "/zones/${zone_id}/purge_cache")
if ! printf "%s" "$resp" | python3 -c "import json, sys; d = json.load(sys.stdin); sys.exit(0 if d.get(\"success\") else 1)"; then
  echo "Cloudflare cache purge failed: $resp" >&2
  exit 1
fi
echo "purged HTML cache for /, /about, /nav"

sleep 1
for path in "/" "/about" "/nav"; do
  url="${main_origin}${path}"
  first=$(curl --silent --show-error --max-time 15 -D - -o /dev/null -H "Accept: text/html,application/xhtml+xml" "$url" | awk "BEGIN{IGNORECASE=1} /^cf-cache-status:/{gsub(/\r/, \"\", \$2); print \$2}")
  second=$(curl --silent --show-error --max-time 15 -D - -o /dev/null -H "Accept: text/html,application/xhtml+xml" "$url" | awk "BEGIN{IGNORECASE=1} /^cf-cache-status:/{gsub(/\r/, \"\", \$2); print \$2}")
  echo "cache $url: ${first:-unknown} -> ${second:-unknown}"
  if [[ "$first" != "MISS" || "$second" != "HIT" ]]; then
    echo "Warning: expected MISS -> HIT for $url (got ${first:-unknown} -> ${second:-unknown})" >&2
    exit 1
  fi
done
