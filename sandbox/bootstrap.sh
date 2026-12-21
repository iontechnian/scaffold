#!/bin/bash
# Runs as the node user at every start. Idempotent: clones the repo once, installs and builds once,
# and (re)writes git identity and the scaffold MCP connection from the current settings.
set -uo pipefail

REPO_DIR=/workspace/scaffold
REPO=${SANDBOX_REPO:-iontechnian/scaffold}

if [ -z "${GH_TOKEN:-}" ]; then
  echo "bootstrap: GH_TOKEN is not set; skipping clone and GitHub setup (see docs/sandbox.md)" >&2
else
  gh auth setup-git >/dev/null
fi

[ -n "${GIT_USER_NAME:-}" ] && git config --global user.name "$GIT_USER_NAME"
[ -n "${GIT_USER_EMAIL:-}" ] && git config --global user.email "$GIT_USER_EMAIL"
git config --global init.defaultBranch main
git config --global pull.ff only

if [ ! -d "$REPO_DIR/.git" ] && [ -n "${GH_TOKEN:-}" ]; then
  echo "bootstrap: cloning $REPO into $REPO_DIR"
  gh repo clone "$REPO" "$REPO_DIR" || { echo "bootstrap: clone failed" >&2; exit 1; }
fi

if [ -d "$REPO_DIR/.git" ] && [ ! -d "$REPO_DIR/node_modules" ]; then
  echo "bootstrap: installing and building (first start only)"
  (cd "$REPO_DIR" && npm ci --ignore-scripts --no-audit --no-fund && npm run build) \
    || echo "bootstrap: install or build failed; run them by hand to see why" >&2
fi

# Chromium for the Playwright version the main checkout locks (Storybook's story tests), into the
# image's shared PLAYWRIGHT_BROWSERS_PATH; quick when it is already there. A worktree that locks
# another version installs its own the same way (packages/storybook/CLAUDE.md).
if [ -x "$REPO_DIR/node_modules/.bin/playwright" ]; then
  (cd "$REPO_DIR" && npx playwright install chromium >/dev/null) \
    || echo "bootstrap: installing Chromium for Playwright failed; story tests won't run until it does" >&2
fi

# The repo's .mcp.json starts scaffold over stdio on the local database (SCAFFOLD_DATABASE_URL),
# which inside the sandbox would be an empty tracker, or none. A local-scope server of the same name takes precedence and
# points at the person's real tracker on the host, over HTTP, with a scoped token.
if [ -d "$REPO_DIR" ] && [ -n "${SANDBOX_TASKER_MCP_URL:-}" ] && [ -n "${SANDBOX_TASKER_TOKEN:-}" ]; then
  cd "$REPO_DIR"
  # The server's name before DOCS-11 (decisions.md D40): drop a stale entry left in the volume.
  claude mcp remove --scope local scaffold-tasker >/dev/null 2>&1 || true
  claude mcp remove --scope local scaffold >/dev/null 2>&1 || true
  claude mcp add --scope local --transport http scaffold "$SANDBOX_TASKER_MCP_URL" \
    --header "Authorization: Bearer $SANDBOX_TASKER_TOKEN" >/dev/null \
    && echo "bootstrap: scaffold MCP -> $SANDBOX_TASKER_MCP_URL"
else
  echo "bootstrap: SANDBOX_TASKER_MCP_URL or SANDBOX_TASKER_TOKEN not set; agents won't reach the tracker" >&2
fi

# The runner's Claude token (RUN-5, decisions.md D72 (2)). Claude Code strips CLAUDE_CODE_OAUTH_TOKEN
# from the shells it starts, so the runner reads it from a file (CLAUDE_CODE_OAUTH_TOKEN_FILE, this
# path by default). Written from the container's environment, mode 600; never printed.
RUNNER_TOKEN_FILE=/home/node/.config/scaffold-runner/oauth-token
if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  (umask 077 && mkdir -p "$(dirname "$RUNNER_TOKEN_FILE")" && printf '%s\n' "$CLAUDE_CODE_OAUTH_TOKEN" > "$RUNNER_TOKEN_FILE") \
    && echo "bootstrap: runner Claude token -> $RUNNER_TOKEN_FILE"
elif [ ! -s "$RUNNER_TOKEN_FILE" ]; then
  echo "bootstrap: CLAUDE_CODE_OAUTH_TOKEN not set and $RUNNER_TOKEN_FILE missing; the runner can't start agents (docs/sandbox.md)" >&2
fi
