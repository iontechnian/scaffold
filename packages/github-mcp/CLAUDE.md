# github-mcp: notes for agents

The layout of `@scaffold/github-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/github-mcp/src/` (`@scaffold/github-mcp`, docs/suite/github.md §9, decisions.md D62): laid out like diagram-mcp. `module.ts` (`githubMcp`, no tools yet), `context.ts` (its `Services`: the platform's and GitHub's; GH-6 adds Tasker's for task refs) and `instructions.ts` (`GITHUB_INSTRUCTIONS`, empty until GH-6, so the composed instructions leave it out). GH-6 adds `tools/pull-requests.ts` (`link_pull_request`, `unlink_pull_request`). No tool ever reads or sets the GitHub token, a space's repo or the process settings. The server lists it after `diagramMcp` in `modules.ts`; `SCAFFOLD_MCP_MODULES` may leave out `github`.
