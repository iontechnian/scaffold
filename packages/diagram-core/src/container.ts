import { ActivityLogger, asPlatformDb, type ActorScope, type PlatformServices, type Root } from "@scaffold/platform-core";
import type { DiagramNeeds } from "./needs.js";
import { DiagramService } from "./services/diagram.service.js";

/**
 * Diagram's composition root, like Docs' `container.ts`: wires its services for one actor scope with
 * plain constructor injection. Runs once per scope (per HTTP request), so it only allocates small
 * objects. Diagram has no tables: it reads and writes diagram docs through Docs' port (`needs.docs`).
 */
export function createDiagramServices(root: Root<any>, scope: ActorScope, platform: PlatformServices, needs: DiagramNeeds = {}) {
  const { clock, ids } = root;
  // Entries carry explicit subjects (the diagram's `doc://` link), so the logger needs no default.
  const activity = new ActivityLogger(scope, clock, ids, platform.links);
  return {
    diagrams: new DiagramService(asPlatformDb(root.db), scope, needs.docs, activity, clock, platform.links),
  };
}

/** Diagram's own services, as its module contributes them. */
export type DiagramServices = ReturnType<typeof createDiagramServices>;
