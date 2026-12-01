#!/usr/bin/env bash
set -euo pipefail

local_origin="${LOCAL_ORIGIN:-http://127.0.0.1:3000}"
main_origin="${MAIN_ORIGIN:-https://labulubius.com}"

extract_assets() {
  grep -oE "_next/static/chunks/[^\"'<> ]+\.(js|css)" | sort -u
}

stale=0
for path in "/" "/about" "/nav"; do
  local_assets=$(curl --fail --silent --show-error --max-time 10 -H "Accept: text/html,application/xhtml+xml" "${local_origin}${path}" | extract_assets)
  edge_assets=$(curl --fail --silent --show-error --max-time 15 -H "Accept: text/html,application/xhtml+xml" "${main_origin}${path}" | extract_assets)
  if [[ "$local_assets" != "$edge_assets" ]]; then
    echo "STALE Cloudflare edge HTML detected for ${main_origin}${path}" >&2
    stale=1
  else
    echo "fresh ${main_origin}${path} (edge matches origin)"
  fi
done

if [[ "$stale" -ne 0 ]]; then
  echo "" >&2
  echo "Run on macmini to purge Cloudflare HTML cache with Accept: text/html:" >&2
  echo "  ~/.local/bin/labulubius-purge-cache" >&2
  exit 1
fi
