import type { ScaffoldModule } from "@scaffold/platform-core";
import { createDiagramServices, type DiagramServices } from "./container.js";
import type { DiagramNeeds } from "./needs.js";

/**
 * Diagram as a scaffold module (docs/suite/diagram.md, platform.md §3). A diagram is a doc of kind
 * `diagram`, so this module has no tables or migrations of its own: Docs stores diagrams, and
 * diagram-core adds the kind (`diagramDocKinds`, which the composition passes to Docs' needs, along
 * with the `#node=`/`#edge=` fragments it checks). Its services (`diagrams`: `applyOps`; layout from
 * DIAG-3) read and write diagram docs through Docs' content port, which the composition passes as
 * `DiagramNeeds.docs` (decisions.md D52).
 */
export const diagramModule: ScaffoldModule<DiagramServices, DiagramNeeds> = {
  name: "diagram",
  migrations: {},
  createServices: (root, scope, needs, platform) => createDiagramServices(root, scope, platform, needs),
};
