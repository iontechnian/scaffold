import { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { one, readJson } from "@scaffold/platform-mcp";
import type { McpContext } from "../context.js";

/** task://REF: attachable context, read as this connection's identity. */
export function registerTaskResource({ server, svc }: McpContext) {
  server.registerResource(
    "task",
    new ResourceTemplate("task://{ref}", {
      // Listing every task could be huge; list the most recently updated open ones.
      list: async () => ({
        resources: (await svc.services.tasks.queryTasks({ sort: "updated", limit: 100 })).tasks.map((t) => ({
          uri: `task://${t.ref}`,
          name: `${t.ref} ${t.title}`,
          description: `${t.status} · ${t.space}/${t.list}${t.assignees.length ? ` · ${t.assignees.join(", ")}` : ""}`,
          mimeType: "application/json",
        })),
      }),
      complete: {
        // Prefix-match refs of recently updated open tasks ("TASK" -> TASKER-1, ...); otherwise search titles.
        ref: async (value) => {
          const v = value.trim().toLowerCase();
          const recent = (await svc.services.tasks.queryTasks({ sort: "updated", limit: 200 })).tasks.map((t) => t.ref);
          const byRef = recent.filter((r) => r.toLowerCase().startsWith(v));
          if (byRef.length || !v) return byRef.slice(0, 50);
          return (await svc.services.tasks.queryTasks({ text: v, sort: "updated", limit: 20 })).tasks.map((t) => t.ref);
        },
      },
    }),
    {
      title: "Task",
      description: "One task with full context (description, metadata, subtasks, dependencies, comments, recent activity); identical to get_task.",
      mimeType: "application/json",
    },
    (uri, vars) => readJson(uri, () => svc.services.tasks.getTask({ task: decodeURIComponent(one(vars.ref)) })),
  );
}
