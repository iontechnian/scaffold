import { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { one, readJson } from "@scaffold/platform-mcp";
import type { McpContext } from "../context.js";

/** space://KEY: the space plus its open top-level tasks. */
export function registerSpaceResource({ server, svc }: McpContext) {
  server.registerResource(
    "space",
    new ResourceTemplate("space://{key}", {
      list: async () => ({
        resources: (await svc.services.spaces.listSpaces()).map((sp) => ({
          uri: `space://${sp.key}`,
          name: `${sp.key} ${sp.name}`,
          description: sp.description ?? undefined,
          mimeType: "application/json",
        })),
      }),
      complete: { key: async (value) => (await svc.services.spaces.listSpaces()).map((sp) => sp.key).filter((k) => k.toLowerCase().startsWith(value.trim().toLowerCase())) },
    }),
    {
      title: "Space",
      description: "A space with its description, statuses (with descriptions), lists (grouped into folders when it has any) and custom fields, plus its open top-level tasks.",
      mimeType: "application/json",
    },
    (uri, vars) =>
      readJson(uri, async () => {
        const key = decodeURIComponent(one(vars.key));
        const space = await svc.services.spaces.getSpace(key);
        const open = await svc.services.tasks.queryTasks({ space: space.key, parent: "none", sort: "position", limit: 200 });
        return { ...space, open_tasks: open.tasks, open_tasks_total: open.total };
      }),
  );
}
