import type { DiagramDocument } from "@scaffold/diagram-core";

/** A small placed diagram: a server group (with a nested api group) around two nodes, a database outside, three arrows. */
export function systemDiagram(): DiagramDocument {
  return {
    format: "scaffold-diagram",
    version: 1,
    nodes: [
      { id: "web", label: "Web app", kind: "ui", description: "The React app.", links: ["file://packages/scaffold-web"] },
      { id: "api", label: "HTTP API", kind: "service", group: "routes", links: ["task://TASKER-40", "doc://arch/auth#node=api"] },
      { id: "mcp", label: "MCP endpoint", group: "server" },
      { id: "db", label: "Database", kind: "database" },
    ],
    edges: [
      { id: "web-api", from: "web", to: "api", label: "HTTP /api", kind: "calls" },
      { id: "api-db", from: "api", to: "db", kind: "writes", bidirectional: true },
      { id: "mcp-api", from: "mcp", to: "api" },
    ],
    groups: [
      { id: "routes", label: "Routes", parent: "server" },
      { id: "server", label: "Server", description: "The one Node process." },
    ],
    layout: {
      nodes: {
        web: { x: 100, y: 0 },
        api: { x: 140, y: 200, w: 160 },
        mcp: { x: 360, y: 200, color: "#ff0000" },
        db: { x: 100, y: 400 },
      },
      groups: {
        server: { x: 100, y: 120, w: 420, h: 200 },
        routes: { x: 120, y: 160, w: 200, h: 120 },
      },
      edges: {},
    },
  };
}
