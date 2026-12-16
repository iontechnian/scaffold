# runner-mcp: notes for agents

The layout of `@scaffold/runner-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/runner-mcp/src/` (`@scaffold/runner-mcp`, docs/suite/runner.md §7, decisions.md D74): the runner module's MCP part, laid out like github-mcp. `module.ts` (`runnerMcp`: no tools and no instructions section yet, as github-mcp was in GH-2) and `context.ts` (its `Services`: the platform's and runner-core's). RUN-4 adds the read-only view of a task's runs as `tools/<entity>.ts`, registered with one line in `module.ts`, and an `instructions.ts`. Registering runners, heartbeats and assigning spaces stay HTTP and CLI only. The server lists it after `githubMcp` in `modules.ts`; `SCAFFOLD_MCP_MODULES` may leave out `runner`.
