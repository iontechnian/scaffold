#!/bin/bash
# Outbound allowlist for a sandbox made by `scaffold sandbox up` (docs/sandbox.md). Everything not listed is rejected:
#   - loopback (includes Docker's embedded DNS at 127.0.0.11)
#   - the sandbox's service containers (its Postgres), on their ports
#   - the scaffold server, on its one port
#   - the definition's allowlist (and GitHub's address ranges when github.com is on it), on ports 22/80/443
# Only the filter table's OUTPUT chain is touched, so Docker's DNS NAT rules stay intact.
# Settings are read from /etc/sandbox/firewall.env, written by entrypoint.sh at start, so re-running
# this script (sudo init-firewall.sh) re-applies the same allowlist and refreshes rotated CDN addresses.
set -euo pipefail

CONFIG=/etc/sandbox/firewall.env
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"

# shellcheck disable=SC2206
DOMAINS=(${ALLOWLIST:-} ${EXTRA_DOMAINS:-})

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
github=no
for d in "${DOMAINS[@]}"; do [ "$d" = github.com ] && github=yes; done
if [ "$github" = yes ]; then
  if meta=$(curl -fsS --max-time 10 https://api.github.com/meta); then
    echo "$meta" | jq -r '(.web + .api + .git)[]' | grep -v ':' | while read -r cidr; do
      ipset add sandbox-allow-new "$cidr" -exist
    done
  else
    echo "firewall: warning: could not fetch GitHub address ranges; relying on DNS for github.com" >&2
  fi
fi
ipset swap sandbox-allow-new sandbox-allow
ipset destroy sandbox-allow-new

iptables -F OUTPUT
iptables -A OUTPUT -o lo -j ACCEPT
iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
services_seen=""
for service in ${SERVICES:-}; do
  for ip in $(resolve "${service%%:*}"); do
    iptables -A OUTPUT -d "$ip" -p tcp --dport "${service##*:}" -j ACCEPT
    services_seen="$services_seen $service=$ip"
  done
done
tracker_ips=""
if [ -n "${TRACKER_HOST:-}" ] && [ -n "${TRACKER_PORT:-}" ]; then
  tracker_ips=$(resolve "$TRACKER_HOST")
  for ip in $tracker_ips; do iptables -A OUTPUT -d "$ip" -p tcp --dport "$TRACKER_PORT" -j ACCEPT; done
fi
iptables -A OUTPUT -p tcp -m multiport --dports 22,80,443 -m set --match-set sandbox-allow dst -j ACCEPT
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited

if command -v ip6tables >/dev/null && ip6tables -L OUTPUT >/dev/null 2>&1; then
  ip6tables -F OUTPUT
  ip6tables -A OUTPUT -o lo -j ACCEPT
  ip6tables -A OUTPUT -j REJECT
fi

# Prove it: an unlisted site must fail, and a listed one must work.
if curl -fsS --max-time 5 -o /dev/null https://example.com 2>/dev/null; then
  echo "firewall: FAILED, example.com is reachable" >&2
  exit 1
fi
if [ "$github" = yes ] && ! curl -fsS --max-time 10 -o /dev/null https://api.github.com/zen; then
  echo "firewall: FAILED, api.github.com is not reachable" >&2
  exit 1
fi
[ -n "${TRACKER_HOST:-}" ] && [ -z "$tracker_ips" ] && echo "firewall: warning: could not resolve the scaffold server's host $TRACKER_HOST" >&2
echo "firewall: on (scaffold: ${TRACKER_HOST:-none}:${TRACKER_PORT:-}, services:${services_seen:- none})"
