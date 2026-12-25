# platform-mcp: notes for agents

The layout of `@scaffold/platform-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/platform-mcp/src/` (`@scaffold/platform-mcp`, the MCP layer every tool's mcp package builds on; platform.md §7):

- `mcp-handle.ts`: `McpHandle<S>`, what the server needs from a `Scaffold` or `TaskerService`.
- `run.ts`: `createRun`: persona resolution via `actor` and error mapping; its `strict` option refuses unknown arguments.
- `strict-input.ts`: `strictInput(shape)`, the input schema that keeps unknown arguments for `run`'s `strict` to refuse with `VALIDATION`, hint listing the accepted ones; for a tool whose call with fewer arguments does something else, such as claim_task, and set_playbook/reset_playbook, whose call without `space` acts instance-wide.
- `serialize.ts`.
- `tool-text.ts`: `ToolText`, a result `run` returns as plain text, not JSON, such as Diagram's outline (D55).
- `read-json.ts`: `readJson`, which resource reads use to return JSON and turn a `ScaffoldError` into a thrown message with its hint, and `one` for a URI template variable.
- `annotations.ts`: the `read`/`write` presets.
- `mcp-context.ts`: `McpContext<S>`.
- `mcp-module.ts`: `McpModule`: tools, resources and prompts in client order, plus an instructions section, and `latePrompts`, registered after every module's prompts, for prompts named by data; a registration may be async (decisions.md D47).
- `instructions.ts`: the platform `PREAMBLE` (identity and personas, activity, errors) and `composeInstructions`.
- `create-mcp-server.ts`: `createMcpServer(scaffold, modules, info?)`, async: it awaits each registration in order, so callers `await` it.
- `check-modules.ts`: `REQUIRED_MCP_MODULE` (`tasker`, D23) and `checkModules`, which refuses a module given twice or no Tasker module.
- `select-modules.ts`: `selectMcpModules(modules, filter, setting, toolless)`, which applies `SCAFFOLD_MCP_MODULES` (D40) for `scaffold-server/src/modules.ts`: an unknown name is VALIDATION, `tasker` is required, toolless modules may be named.
- `server-info.ts`: `McpServerInfo` and `SCAFFOLD_SERVER_INFO` (`scaffold` 0.3.0, D40, D88).
