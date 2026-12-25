# runner-mcp: notes for agents

The layout of `@scaffold/runner-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/runner-mcp/src/` (`@scaffold/runner-mcp`, docs/suite/runner.md §7, decisions.md D74): the runner module's MCP part, laid out like github-mcp.

- `module.ts`: `runnerMcp`. The server lists it after `githubMcp` in `modules.ts`; `SCAFFOLD_MCP_MODULES` may leave out `runner`.
- `context.ts`: its `Services` (the platform's and runner-core's); `read`.
- `instructions.ts`: `RUNNER_INSTRUCTIONS`, its section of the server instructions.
- `tools/runs.ts`: `list_runs`, a task's runs with stages and decisions, read-only.
- Registering runners, heartbeats, assigning spaces and writing runs stay HTTP (and CLI) only.
- Tests (`test/module.test.ts`) compose it after tasker-mcp.
