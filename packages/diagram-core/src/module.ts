import type { ScaffoldModule } from "@scaffold/platform-core";

/**
 * Diagram as a scaffold module (docs/suite/diagram.md, platform.md §3). A diagram is a doc of kind
 * `diagram`, so this module has no tables or migrations of its own: Docs stores diagrams, and
 * diagram-core adds the kind (`diagramDocKinds`, which the composition passes to Docs' needs, along
 * with the `#node=`/`#edge=` fragments it checks). Its services (`applyOps`, layout; DIAG-2 on) are
 * added here as they come.
 */
export const diagramModule: ScaffoldModule<{}> = {
  name: "diagram",
  migrations: {},
  createServices: () => ({}),
};
