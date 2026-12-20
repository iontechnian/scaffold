#!/bin/bash
# Outbound allowlist for the sandbox. Everything not listed is rejected:
#   - loopback (includes Docker's embedded DNS at 127.0.0.11)
#   - the compose Postgres service
#   - the host's scaffold server, on its one port
#   - GitHub (address ranges from api.github.com/meta) and the domains below, on ports 80/443/22
# Only the filter table's OUTPUT chain is touched, so Docker's DNS NAT rules stay intact.
# Settings are read from /etc/sandbox/firewall.env, written by entrypoint.sh at start, so re-running
# this script (sudo init-firewall.sh) re-applies the same allowlist and refreshes rotated CDN addresses.
set -euo pipefail

CONFIG=/etc/sandbox/firewall.env
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"

DOMAINS=(
  registry.npmjs.org
  api.anthropic.com console.anthropic.com claude.ai platform.claude.com
  statsig.com sentry.io
  github.com api.github.com codeload.github.com objects.githubusercontent.com raw.githubusercontent.com
  # Playwright 1.6x fetches Chromium as Chrome for Testing: cdn.playwright.dev redirects to storage.googleapis.com.
  cdn.playwright.dev playwright.download.prss.microsoft.com playwright.azureedge.net storage.googleapis.com
)
# shellcheck disable=SC2206
DOMAINS+=(${EXTRA_DOMAINS:-})

# getent, not dig: bookworm's dig segfaulted in a fresh build (2026-12-16), which left the allowlist empty.
resolve() { getent ahostsv4 "$1" | awk '{print $1}' | grep -E '^[0-9]+(\.[0-9]+){3}$' | sort -u || true; }

# Resolve everything before blocking traffic.
ipset create sandbox-allow hash:net -exist
ipset create sandbox-allow-new hash:net -exist
ipset flush sandbox-allow-new
for d in "${DOMAINS[@]}"; do
  ips=$(resolve "$d")
  [ -z "$ips" ] && echo "firewall: warning: could not resolve $d" >&2
  for ip in $ips; do ipset add sandbox-allow-new "$ip" -exist; done
done
if meta=$(curl -fsS --max-time 10 https://api.github.com/meta); then
  echo "$meta" | jq -r '(.web + .api + .git)[]' | grep -v ':' | while read -r cidr; do
    ipset add sandbox-allow-new "$cidr" -exist
  done
else
  echo "firewall: warning: could not fetch GitHub address ranges; relying on DNS for github.com" >&2
fi
ipset swap sandbox-allow-new sandbox-allow
ipset destroy sandbox-allow-new

postgres_ips=$(resolve "${POSTGRES_HOST:-postgres}")
host_ip=$(getent ahostsv4 host.docker.internal | awk 'NR==1 {print $1}' || true)

iptables -F OUTPUT
iptables -A OUTPUT -o lo -j ACCEPT
iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
for ip in $postgres_ips; do iptables -A OUTPUT -d "$ip" -p tcp --dport 5432 -j ACCEPT; done
if [ -n "$host_ip" ] && [ -n "${TASKER_HOST_PORT:-}" ]; then
  iptables -A OUTPUT -d "$host_ip" -p tcp --dport "$TASKER_HOST_PORT" -j ACCEPT
fi
iptables -A OUTPUT -p tcp -m multiport --dports 22,80,443 -m set --match-set sandbox-allow dst -j ACCEPT
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited

if command -v ip6tables >/dev/null && ip6tables -L OUTPUT >/dev/null 2>&1; then
  ip6tables -F OUTPUT
  ip6tables -A OUTPUT -o lo -j ACCEPT
  ip6tables -A OUTPUT -j REJECT
fi

# Prove it: an unlisted site must fail, a listed one must work.
if curl -fsS --max-time 5 -o /dev/null https://example.com 2>/dev/null; then
  echo "firewall: FAILED, example.com is reachable" >&2
  exit 1
fi
if ! curl -fsS --max-time 10 -o /dev/null https://api.github.com/zen; then
  echo "firewall: FAILED, api.github.com is not reachable" >&2
  exit 1
fi
echo "firewall: on (host tasker port: ${TASKER_HOST_PORT:-none}, postgres: ${postgres_ips:-not found})"
