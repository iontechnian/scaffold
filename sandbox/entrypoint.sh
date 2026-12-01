#!/bin/bash
# Runs as root when the container starts: firewall, then bootstrap as the node user, then idle.
# Work happens in shells opened with `docker compose exec -u node dev ...` (see docs/sandbox.md).
set -euo pipefail

# The firewall reads its settings from a root-owned file, so the node user can re-apply it with
# sudo but can't change what it allows.
mkdir -p /etc/sandbox
port=$(printf '%s' "${SANDBOX_TASKER_MCP_URL:-}" | sed -nE 's#^https?://host\.docker\.internal:([0-9]+).*#\1#p')
{
  printf 'TASKER_HOST_PORT=%q\n' "$port"
  printf 'EXTRA_DOMAINS=%q\n' "${SANDBOX_EXTRA_DOMAINS:-}"
  printf 'POSTGRES_HOST=postgres\n'
} > /etc/sandbox/firewall.env
chmod 0644 /etc/sandbox/firewall.env

if [ "${SANDBOX_FIREWALL:-on}" = "off" ]; then
  echo "firewall: OFF (SANDBOX_FIREWALL=off)"
else
  /usr/local/bin/init-firewall.sh
fi

# Named volumes start out owned by root.
chown node:node /workspace /home/node/.claude

runuser -u node -- /usr/local/bin/bootstrap.sh || echo "bootstrap: failed, see the messages above" >&2

echo "sandbox: ready"
exec sleep infinity
