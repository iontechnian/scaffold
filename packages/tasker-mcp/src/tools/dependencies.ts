import { actingAsShape, setDependencyShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerDependencyTools({ server, run }: McpContext) {
  server.registerTool(
    "set_dependency",
    {
      title: "Add or remove a dependency",
      description:
        "Declare that `task` cannot start until `depends_on` is done (or remove that link). Blocked tasks are excluded from ready work. Cycles are rejected.",
      inputSchema: { ...setDependencyShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.dependencies.setDependency(a)),
  );
}
