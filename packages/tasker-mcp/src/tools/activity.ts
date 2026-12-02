import { actingAsShape, getActivityShape } from "@scaffold/tasker-core";
import { read, type McpContext } from "../context.js";

// Every tool's `actor` is the persona to act as (actingAsShape), so the actor filter is `by_actor` here.
const { actor: actorFilter, ...filters } = getActivityShape;

export function registerActivityTools({ server, run }: McpContext) {
  server.registerTool(
    "get_activity",
    {
      title: "Activity log",
      description:
        "Chronological audit log of who changed what. Filter by task, space or `by_actor`, or by `subject`: an exact URI (e.g. \"doc://arch/overview\", \"task://WEB-12\") or a prefix ending in \"/\" (e.g. \"doc://arch/\" for a whole collection). \"space://KEY\" matches only entries about the space itself; use `space` for everything in it. Pass the returned `cursor` as `since` next time to fetch only new events.",
      inputSchema: { ...filters, by_actor: actorFilter, ...actingAsShape },
      annotations: read,
    },
    run((s, { by_actor, ...a }) => s.services.activity.getActivity({ ...a, actor: by_actor })),
  );
}
