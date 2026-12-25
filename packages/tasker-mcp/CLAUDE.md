# tasker-mcp: notes for agents

The layout of `@scaffold/tasker-mcp`, an adapter: it follows the same one-file-per-unit rule. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

- `tasker-mcp/src/`: `module.ts` exports `taskerMcp`, Tasker's `McpModule`, and registers each tool, resource and prompt module on one line (in the order clients list them); `server.ts` keeps `createMcpServer(svc)`, a wrapper composing `taskerMcp` alone (used by tests; every entry point serves every module from scaffold-server); `context.ts` binds platform-mcp's `McpContext` to Tasker's `Services` and re-exports `serialize` and the annotation presets (`run()` lives in platform-mcp); `tools/<entity>.ts` exports `register<Entity>Tools(ctx)`; `resources/<name>.ts` and `prompts/<name>.ts` likewise. `instructions.ts` holds Tasker's section of the server instructions as one document (it's prose agents read top to bottom, so it's edited as a whole); what holds for every tool is platform-mcp's preamble.
- `resources/space.ts`: `space://KEY`, the space with its open top-level tasks; `resources/task.ts`: `task://REF`, a task as attachable context, read as this connection's identity.
- `prompts/plan-goal.ts`: `plan_goal`, fixed mechanics plus the editable `plan` playbook, resolved per call; `prompts/review-task.ts`: `review_task`, the same with the `review` playbook of the task's space.
- `prompts/custom.ts`: `registerCustomPrompts`, the prompts an admin defined (`scaffold prompt set`), registered in `taskerMcp.latePrompts` after every module's prompts (D47); a stored name a module's prompt already uses is skipped.
- `prompts/prompt-helpers.ts`: `completeSpace`/`completeTask` (argument completion), `ensurePersona` (registers the persona a prompt asks for), `promptError`, `userMessage`.

Tasker features that span packages (folders, milestones, custom prompts, evidence, playbooks and process settings) are described once, in `packages/tasker-core/CLAUDE.md`, including their MCP tools, routes and web pieces.
