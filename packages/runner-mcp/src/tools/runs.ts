import { listRunsShape } from "@scaffold/runner-core";
import { actingAsShape } from "@scaffold/platform-core";
import { read, type McpContext } from "../context.js";

/**
 * A task's runs, read-only (docs/suite/runner.md §7, decisions.md D74 (1)): what a runner did on a
 * task, attempt by attempt. Runs are written by the runner over HTTP, never over MCP.
 */
export function registerRunTools({ server, run }: McpContext) {
  server.registerTool(
    "list_runs",
    {
      title: "List a task's runs",
      description:
        "A task's runs: each attempt a runner (the program in a sandbox that builds released tasks) made at it, oldest first, with its status (active, waiting for the person to merge its PR, or ended: merged, closed, parked, failed), runner, PR, its stages in order (prepare, build, check, review, follow-up, hand-off, each with status, agent session, model, tokens and cost and a short summary), the decisions taken and the total usage. Read-only; an empty list when no runner has worked on the task.",
      inputSchema: { ...listRunsShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.runs.listForTask(a)),
  );
}
