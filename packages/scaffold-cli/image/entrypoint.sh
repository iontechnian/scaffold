#!/bin/bash
# Runs as root when a sandbox made by `scaffold sandbox up` starts (docs/sandbox.md): the firewall,
# then bootstrap as the node user, then the runner in the foreground (its log is `scaffold sandbox
# logs`), or idle when there is no runner to start. The launcher passes everything as SANDBOX_* variables.
set -euo pipefail

# The firewall reads its settings from a root-owned file, so the node user can re-apply it with
# sudo but can't change what it allows.
mkdir -p /etc/sandbox
{
  printf 'ALLOWLIST=%q\n' "${SANDBOX_ALLOWLIST:-}"
  printf 'EXTRA_DOMAINS=%q\n' "${SANDBOX_EXTRA_DOMAINS:-}"
  printf 'SERVICES=%q\n' "${SANDBOX_SERVICES:-}"
  printf 'TRACKER_HOST=%q\n' "${SANDBOX_TRACKER_HOST:-}"
  printf 'TRACKER_PORT=%q\n' "${SANDBOX_TRACKER_PORT:-}"
} > /etc/sandbox/firewall.env
chmod 0644 /etc/sandbox/firewall.env

if [ "${SANDBOX_FIREWALL:-on}" = "off" ]; then
  echo "firewall: OFF (SANDBOX_FIREWALL=off)"
else
  /usr/local/bin/init-firewall.sh
fi

# Named volumes start out owned by root.
mkdir -p /home/node/.local/state
chown node:node /workspace /home/node/.claude /home/node/.local /home/node/.local/state

runuser -u node -- /usr/local/bin/bootstrap.sh || echo "bootstrap: failed, see the messages above" >&2

repos=${SANDBOX_REPOS:-}
main_repo=${repos%% *}
main_dir=/workspace/${main_repo##*/}
runner=$main_dir/packages/scaffold-runner/dist/main.js
echo "sandbox: ready"
if [ "${SANDBOX_RUNNER:-on}" = "on" ] && [ -n "$main_repo" ] && [ -f "$runner" ]; then
  echo "sandbox: starting runner ${SCAFFOLD_RUNNER_NAME:-} from $main_dir"
  cd "$main_dir"
  exec runuser -u node -- node "$runner"
fi
[ "${SANDBOX_RUNNER:-on}" = "on" ] && echo "sandbox: no runner at $runner; idle (open a shell with docker exec)" >&2
exec sleep infinity
