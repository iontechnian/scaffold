import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TaskerError, type TaskerService } from "@scaffold/tasker-core";

/** Drop nulls to keep responses compact; agents treat a missing field as empty. */
export function serialize(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (v === null ? undefined : v));
}

/** Builds `run`: resolves the optional per-call `actor` persona, then runs the handler as that identity. */
export function createRun(svc: TaskerService) {
  return function run<A extends { actor?: string }>(fn: (s: TaskerService, args: Omit<A, "actor">) => Promise<unknown>) {
    return async (args: A) => {
      try {
        const { actor, ...rest } = args;
        const result = await fn(await svc.actingAs(actor), rest);
        return { content: [{ type: "text" as const, text: serialize(result) }] };
      } catch (err) {
        const payload =
          err instanceof TaskerError
            ? err.toJSON()
            : { error: "INTERNAL", message: err instanceof Error ? err.message : String(err) };
        return { isError: true, content: [{ type: "text" as const, text: serialize(payload) }] };
      }
    };
  };
}

export const read = { readOnlyHint: true, openWorldHint: false } as const;
export const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

/** What every tool, resource and prompt module receives. */
export interface McpContext {
  server: McpServer;
  /** This connection's identity. Tools go through `run` so personas (`actor`) work. */
  svc: TaskerService;
  run: ReturnType<typeof createRun>;
}
