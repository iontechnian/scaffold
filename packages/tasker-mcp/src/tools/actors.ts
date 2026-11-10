import { registerAgentShape, TaskerError } from "@scaffold/tasker-core";
import { serialize, write, type McpContext } from "../context.js";

export function registerActorTools({ server, svc }: McpContext) {
  // Not through run(): registering a persona always happens as the connection itself.
  server.registerTool(
    "register_agent",
    {
      title: "Register an agent persona",
      description:
        "Create or update an agent persona (id, display name, role description) that tools can act as via the `actor` parameter. Use this once per specialised agent, e.g. { id: \"reviewer\", display_name: \"Reviewer\", description: \"Reviews completed tasks\" }. Idempotent.",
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
