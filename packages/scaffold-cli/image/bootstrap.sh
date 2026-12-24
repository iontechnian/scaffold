#!/bin/bash
# Runs as the node user at every start of a sandbox made by `scaffold sandbox up` (docs/sandbox.md).
# Idempotent: clones each repo once, runs the definition's setup in the first one when it changed,
# and (re)writes git identity, the scaffold MCP connection and the runner's Claude token.
set -uo pipefail

# shellcheck disable=SC2206
REPOS=(${SANDBOX_REPOS:-})
MAIN_DIR=""
[ ${#REPOS[@]} -gt 0 ] && MAIN_DIR=/workspace/${REPOS[0]##*/}

if [ -z "${GH_TOKEN:-}" ]; then
  echo "bootstrap: GH_TOKEN is not set; skipping clone and GitHub setup (docs/sandbox.md)" >&2
elif command -v gh >/dev/null; then
  gh auth setup-git >/dev/null
fi

[ -n "${GIT_USER_NAME:-}" ] && git config --global user.name "$GIT_USER_NAME"
[ -n "${GIT_USER_EMAIL:-}" ] && git config --global user.email "$GIT_USER_EMAIL"
git config --global init.defaultBranch main
git config --global pull.ff only

for repo in "${REPOS[@]}"; do
  dir=/workspace/${repo##*/}
  if [ ! -d "$dir/.git" ] && [ -n "${GH_TOKEN:-}" ]; then
    echo "bootstrap: cloning $repo into $dir"
    gh repo clone "$repo" "$dir" || echo "bootstrap: cloning $repo failed" >&2
  fi
done

# The definition's setup, in order, in the first repo: once, and again when the setup changes
# (`scaffold sandbox update` with a new definition version). A failed command stops it, to be rerun next start.
SETUP_DONE=/workspace/.sandbox-setup-done
if [ -n "$MAIN_DIR" ] && [ -d "$MAIN_DIR/.git" ] && [ -n "${SANDBOX_SETUP:-}" ] && [ "$(cat "$SETUP_DONE" 2>/dev/null)" != "$SANDBOX_SETUP" ]; then
  echo "bootstrap: running setup in $MAIN_DIR"
  ok=yes
  while IFS= read -r cmd; do
    [ -z "$cmd" ] && continue
    echo "bootstrap: \$ $cmd"
    (cd "$MAIN_DIR" && bash -c "$cmd") || { echo "bootstrap: setup failed at: $cmd (runs again at the next start)" >&2; ok=no; break; }
  done < <(printf '%s' "$SANDBOX_SETUP" | jq -r '.[]')
  [ "$ok" = yes ] && printf '%s' "$SANDBOX_SETUP" > "$SETUP_DONE"
fi

# Chromium for the Playwright version the main checkout locks (Storybook's story tests), into the
# image's shared PLAYWRIGHT_BROWSERS_PATH; quick when it is already there.
if [ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ] && [ -x "$MAIN_DIR/node_modules/.bin/playwright" ]; then
  (cd "$MAIN_DIR" && npx playwright install chromium >/dev/null) \
    || echo "bootstrap: installing Chromium for Playwright failed; story tests won't run until it does" >&2
fi

# A repo's .mcp.json may point at a scaffold server on 127.0.0.1 (decisions.md D88), which inside the
# sandbox is nothing. A local-scope server of the same name takes precedence and points at the
# scaffold server the launcher signed in to, over HTTP, with the runner's token.
if [ -n "$MAIN_DIR" ] && [ -d "$MAIN_DIR" ] && command -v claude >/dev/null && [ -n "${SANDBOX_TASKER_MCP_URL:-}" ] && [ -n "${SANDBOX_TASKER_TOKEN:-}" ]; then
  cd "$MAIN_DIR"
  claude mcp remove --scope local scaffold-tasker >/dev/null 2>&1 || true
  claude mcp remove --scope local scaffold >/dev/null 2>&1 || true
  claude mcp add --scope local --transport http scaffold "$SANDBOX_TASKER_MCP_URL" \
    --header "Authorization: Bearer $SANDBOX_TASKER_TOKEN" >/dev/null \
    && echo "bootstrap: scaffold MCP -> $SANDBOX_TASKER_MCP_URL"
fi

# The runner's Claude token (RUN-5, decisions.md D72 (2)). Claude Code strips CLAUDE_CODE_OAUTH_TOKEN
# from the shells it starts, so the runner reads it from a file (CLAUDE_CODE_OAUTH_TOKEN_FILE, this
# path by default). Written from the container's environment, mode 600; never printed.
RUNNER_TOKEN_FILE=/home/node/.config/scaffold-runner/oauth-token
if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  (umask 077 && mkdir -p "$(dirname "$RUNNER_TOKEN_FILE")" && printf '%s\n' "$CLAUDE_CODE_OAUTH_TOKEN" > "$RUNNER_TOKEN_FILE") \
    && echo "bootstrap: runner Claude token -> $RUNNER_TOKEN_FILE"
fi
exit 0
