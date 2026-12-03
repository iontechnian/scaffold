import { registerAgentShape, TaskerError } from "@scaffold/tasker-core";
import { serialize, write, type McpContext } from "../context.js";

export function registerActorTools({ server, svc }: McpContext) {
  // Not through run(): registering a persona always happens as the connection itself.
  server.registerTool(
    "register_agent",
    {
      title: "Register an agent persona",
      description:
        "Create or update an agent persona (id, display name, role description) that tools can act as via the `actor` parameter. Use this once per specialised agent, with an id specific to you, e.g. { id: \"alice-docs-writer\", display_name: \"Alice's docs writer\", description: \"Writes and updates docs\" }. A persona belongs to the connection that registers it: only you (and admins) can act as it or change it later, where an agent token created for a human and that human count as one; re-registering your own updates it. The built-in prompts' planner and reviewer are shared by everyone.",
      inputSchema: registerAgentShape,
      annotations: { ...write, idempotentHint: true },
    },
    async (args) => {
      try {
        return { content: [{ type: "text" as const, text: serialize(await svc.services.actors.registerAgent(args)) }] };
      } catch (err) {
        const payload = err instanceof TaskerError ? err.toJSON() : { error: "INTERNAL", message: String(err) };
        return { isError: true, content: [{ type: "text" as const, text: serialize(payload) }] };
      }
    },
  );
}
