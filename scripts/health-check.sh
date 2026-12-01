#!/usr/bin/env bash
set -euo pipefail

main_origin="${MAIN_ORIGIN:-https://labulubius.com}"
body=$(curl --fail --silent --show-error --max-time "${HEALTH_TIMEOUT:-15}" "$main_origin/api/health")
if [[ "$body" != '{"status":"ok"}' ]]; then
  echo "Unexpected health response from $main_origin" >&2
  exit 1
fi
echo "ok $main_origin"

# Retired features are removed, not answered with a tombstone.
for url in "$main_origin/drive" "$main_origin/api/drive" "$main_origin/drive/file/retired" "$main_origin/feeds" "$main_origin/api/news" "$main_origin/pi" "$main_origin/pi/session" "$main_origin/pi-web" "$main_origin/cloudcli"; do
  status=$(curl --silent --show-error --max-time "${HEALTH_TIMEOUT:-15}" --output /dev/null --write-out '%{http_code}' "$url")
  if [[ "$status" != "404" ]]; then
    echo "Expected retired path to return 404: $url (received $status)" >&2
    exit 1
  fi
  echo "retired $url"
done

# Retired hostnames are removed, not kept online to serve an HTTP tombstone.
for retired_hostname in \
  "${RETIRED_DRIVE_HOSTNAME:-drive.labulubius.com}" \
  "${RETIRED_AGENT_HOSTNAME:-pi.labulubius.com}" \
  "${RETIRED_PIWEB_HOSTNAME:-pi-web.labulubius.com}" \
  "${RETIRED_CLOUDCLI_HOSTNAME:-cloudcli.labulubius.com}"; do
for dns_type in A AAAA CNAME; do
  dns_body=$(curl --fail --silent --show-error --max-time "${HEALTH_TIMEOUT:-15}" \
    --header 'Accept: application/dns-json' --get \
    --data-urlencode "name=$retired_hostname" --data-urlencode "type=$dns_type" \
    https://cloudflare-dns.com/dns-query)
  if ! printf '%s' "$dns_body" | python3 -c '
import json, sys
response = json.load(sys.stdin)
sys.exit(0 if response.get("Status") == 3 and not response.get("Answer") else 1)
'; then
    echo "Expected retired DNS NXDOMAIN: $retired_hostname ($dns_type)" >&2
    exit 1
  fi
done
echo "retired DNS $retired_hostname (NXDOMAIN)"
done
