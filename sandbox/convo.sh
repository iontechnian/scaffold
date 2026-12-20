#!/bin/bash
# One Claude Code session's conversation, readable: what the agent says ([say]) and each tool call
# ([tool]), one line each, from the transcript Claude Code writes. Run inside the sandbox, where the
# runner's agents (build, review, decision) write theirs; the run page and list_runs give each
# stage's session id. See docs/sandbox.md ("Agent conversations").
#   sandbox/convo.sh                 the most recently written session
#   sandbox/convo.sh <session-id>    one session (a prefix is enough)
#   sandbox/convo.sh -f [<id>]       follow it as it is written
#   SANDBOX_CONVO_DIR=<dir>          another project's transcripts
set -euo pipefail

dir="${SANDBOX_CONVO_DIR:-$HOME/.claude/projects/-workspace-scaffold}"
follow=0
if [ "${1:-}" = "-f" ]; then follow=1; shift; fi
id="${1:-}"

if [ -z "$id" ]; then
  file=$(ls -t "$dir"/*.jsonl 2>/dev/null | head -1 || true)
else
  file=$(ls -t "$dir/$id"*.jsonl 2>/dev/null | head -1 || true)
fi
if [ -z "$file" ]; then
  echo "convo: no transcript${id:+ starting with $id} in $dir" >&2
  exit 1
fi
echo "== $(basename "$file" .jsonl)" >&2

filter='
select(.type == "assistant" or .type == "user")
| .message.content as $c
| if ($c | type) == "string" then "[\(.type)] \($c[0:400])"
  else ($c[] | if .type == "text" then "[say] \(.text[0:400])"
       elif .type == "tool_use" then "[tool] \(.name) \(.input | tostring | .[0:200])"
       else empty end) end'

if [ "$follow" = 1 ]; then
  tail -n +1 -f "$file" | jq --unbuffered -r "$filter"
else
  jq -r "$filter" "$file"
fi
