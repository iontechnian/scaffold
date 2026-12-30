import { applyDiagramOpsShape, createDiagramShape, getDiagramShape } from "@scaffold/diagram-core";
import { actingAsShape } from "@scaffold/platform-core";
import { read, ToolText, write, type McpContext } from "../context.js";

export function registerDiagramTools({ server, run }: McpContext) {
  server.registerTool(
    "get_diagram",
    {
      title: "Read a diagram",
      description:
        "Read an architecture diagram. By default its outline: a header with its link and version, then groups with their nodes (`id (kind): label. first sentence of the description. links: ...`), nodes in no group, and edges (`from -> to : label (kind) [edge id]`); links show their readable form and \"(missing)\" when what they point at doesn't exist. `node` returns one node in full (whole description, links with their titles, edges in and out). `format: \"json\"` returns the nodes, edges and groups as JSON, without the canvas layout; `format: \"mermaid\"` a Mermaid flowchart of the whole diagram, for a PR or a markdown page (kinds, descriptions and links as %% comments). Pass `version` back to edit_diagram as `expected_version`.",
      inputSchema: { ...getDiagramShape, ...actingAsShape },
      annotations: read,
    },
    run(async (s, a) => {
      const result = await s.services.diagrams.getDiagram(a);
      return typeof result === "string" ? new ToolText(result) : result;
    }),
  );

  server.registerTool(
    "create_diagram",
    {
      title: "Create a diagram",
      description:
        "Create a diagram doc in a docs collection, optionally under a parent doc, or drawn for a markdown page with `page` (the page owns it: hidden from the doc tree, archived and deleted with the page; its embed, returned as `embed`, is appended to the page unless `embed` is false), with the groups, nodes and edges it starts with (each as edit_diagram's add_group, add_node and add_edge take them, without `op`), or with `mermaid`, a Mermaid flowchart to import (a line it can't read is refused, naming the line). Nodes are placed on the canvas for you. Returns its link, version, `owner` (the page, or null) and a summary of what it holds; read it back with get_diagram. Check list_docs first so you don't duplicate an existing diagram.",
      inputSchema: { ...createDiagramShape, ...actingAsShape },
      annotations: write,
    },
    // A diagram is a doc: Diagram builds its content, Docs' service creates it (decisions.md D55).
    run((s, a) => s.services.diagrams.createDiagram(a, s.services.docs)),
  );

  server.registerTool(
    "edit_diagram",
    {
      title: "Edit a diagram",
      description:
        "Change a diagram with a list of ops, applied in order and all or nothing: add_node, update_node, remove_node, add_edge, update_edge, remove_edge, add_group, update_group, remove_group and move (layout only; rarely needed, since new nodes are placed for you). Refer to nodes, edges and groups by id, as get_diagram shows them. Links are checked: an unknown scheme is refused, a link to something that doesn't exist yet is kept and shown as missing. Pass `expected_version` from get_diagram so you don't overwrite someone else's edit; on CONFLICT, re-read and resend. Returns the new version and a summary of what changed.",
      inputSchema: { ...applyDiagramOpsShape, ...actingAsShape },
      annotations: write,
    },
    run(async (s, a) => {
      const { uri, stable_uri, title, version, changed, summary } = await s.services.diagrams.applyOps(a);
      return { uri, stable_uri, title, version, changed, summary };
    }),
  );
}
