# github-mcp: notes for agents

The layout of `@scaffold/github-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/github-mcp/src/` (`@scaffold/github-mcp`, docs/suite/github.md §9, decisions.md D62), laid out like diagram-mcp:
- `module.ts`: `githubMcp`. The server lists it after `diagramMcp` in `modules.ts`; `SCAFFOLD_MCP_MODULES` may leave out `github`.
- `context.ts`: its `Services` (the platform's and GitHub's; tasks are named through `task://`, so no Tasker services); re-exports the `read`/`write` presets.
- `instructions.ts`: `GITHUB_INSTRUCTIONS`: how PRs link themselves by branch, title or `Task:` in the body, get_task's `pull_requests`, linking by hand, `metadata.pr` no longer needed.
- `tools/pull-requests.ts`: `link_pull_request`, `unlink_pull_request`, thin adapters over `svc.services.pullRequests.link`/`unlink`, each followed by a `runPrAutomation` call.
- Tests (`test/server.test.ts`) use github-core's `test/fake-github.ts`.
- No tool ever reads or sets the GitHub token, a space's repo or the process settings.
