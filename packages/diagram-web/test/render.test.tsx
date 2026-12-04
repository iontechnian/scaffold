import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Position } from "@xyflow/react";
import { DiagramCanvas } from "../src/DiagramCanvas";
import { LabelledEdge } from "../src/edges/LabelledEdge";
import type { DiagramEnv } from "../src/env";
import { Inspector } from "../src/inspector/Inspector";
import { systemDiagram } from "./fixtures";

const env: DiagramEnv = {
  renderMarkdown: (text) => <div className="md">{text}</div>,
  links: {
    describe: vi.fn(async () => ({})),
    href: (uri) => (uri.startsWith("task://") || uri.startsWith("doc://") ? `#/link=${uri}` : null),
    follow: () => true,
  },
};

// React Flow renders on the server when nodes have sizes and the flow has a fixed size, so these
// check the markup without a browser (the canvas was also checked in one, see the PR).
const canvas = (selection: Parameters<typeof DiagramCanvas>[0]["selection"] = null) =>
  renderToStaticMarkup(
    <DiagramCanvas doc={systemDiagram()} selection={selection} onSelectionChange={() => {}} width={900} height={600} />,
  );

describe("DiagramCanvas", () => {
  it("draws nodes as cards with their labels and kind badges", () => {
    const html = canvas();
    for (const label of ["Web app", "HTTP API", "MCP endpoint", "Database"]) expect(html).toContain(label);
    expect(html.match(/class="dg-card[ "]/g)).toHaveLength(4);
    expect(html).toContain('<span class="dg-kind">service</span>');
    expect(html).toContain('<span class="dg-kind">database</span>');
  });

  it("draws groups as labelled frames", () => {
    const html = canvas();
    expect(html.match(/class="dg-frame[ "]/g)).toHaveLength(2);
    expect(html).toContain("Server");
    expect(html).toContain("Routes");
  });

  it("lets clicks inside a frame through to the pane, overriding React Flow's inline pointer-events on the wrapper", () => {
    const wrappers = canvas().match(/<div class="react-flow__node react-flow__node-(frame|card)[^>]*>/g) ?? [];
    const frames = wrappers.filter((w) => w.includes("react-flow__node-frame"));
    const cards = wrappers.filter((w) => w.includes("react-flow__node-card"));
    expect(frames).toHaveLength(2);
    for (const w of frames) expect(w).toMatch(/pointer-events:none/);
    for (const w of cards) expect(w).toMatch(/pointer-events:all/);
  });

  it("marks nodes that have a description or links, and the selected one", () => {
    const html = canvas({ kind: "node", id: "db" });
    // web and api (links), and the server group (description).
    expect(html.match(/class="dg-more"/g)).toHaveLength(3);
    expect(html.match(/class="dg-card selected"/g)).toHaveLength(1);
    expect(html).toMatch(/dg-card selected"[^>]*>(?:(?!dg-card).)*Database/);
  });

  it("has the minimap and the zoom controls", () => {
    const html = canvas();
    expect(html).toContain("react-flow__minimap");
    expect(html).toContain("react-flow__controls");
  });
});

describe("Inspector", () => {
  const inspect = (selection: Parameters<typeof Inspector>[0]["selection"]) =>
    renderToStaticMarkup(<Inspector doc={systemDiagram()} selection={selection} env={env} onSelect={() => {}} onClose={() => {}} />);

  it("shows a node's description as markdown, its links and its arrows", () => {
    const html = inspect({ kind: "node", id: "web" });
    expect(html).toContain("<h3>Web app</h3>");
    expect(html).toContain('<div class="md">The React app.</div>');
    expect(html).toContain("file://packages/scaffold-web");
    expect(html).toContain("HTTP /api");
  });

  it("links what the app can open and shows the rest as text", () => {
    const html = inspect({ kind: "node", id: "api" });
    expect(html).toContain('href="#/link=task://TASKER-40"');
    expect(html).toContain('href="#/link=doc://arch/auth#node=api"');
    expect(html).toContain("In <button");
    expect(inspect({ kind: "node", id: "web" })).not.toContain("<a ");
  });

  it("names an unlabelled arrow by its nodes, and shows a group's members", () => {
    expect(inspect({ kind: "edge", id: "mcp-api" })).toContain("<h3>MCP endpoint -&gt; HTTP API</h3>");
    const group = inspect({ kind: "group", id: "server" });
    expect(group).toContain("The one Node process.");
    expect(group).toContain("Routes");
    expect(group).toContain("MCP endpoint");
  });
});

describe("LabelledEdge", () => {
  // React Flow draws arrows only once it has measured the nodes' handles, which needs a browser, so
  // the arrow itself is rendered here on its own.
  const arrow = (data: { label: string | null; kind: string | null }) =>
    renderToStaticMarkup(
      <svg>
        <LabelledEdge
          {...({ id: "e", source: "a", target: "b", sourceX: 0, sourceY: 0, targetX: 0, targetY: 120, selected: false } as any)}
          sourcePosition={Position.Bottom}
          targetPosition={Position.Top}
          markerEnd="url('#end')"
          data={data}
        />
      </svg>,
    );

  it("shows its label on the arrow", () => {
    const html = arrow({ label: "HTTP /api", kind: "calls" });
    expect(html).toContain("HTTP /api");
    expect(html).not.toContain("calls");
    expect(html).toContain("marker-end=\"url(&#x27;#end&#x27;)\"");
  });

  it("shows its kind when it has no label", () => {
    expect(arrow({ label: null, kind: "writes" })).toContain("writes");
  });
});
