// DIAG-8: a diagram embedded in a page: its height from the diagram's bounds, and the markup
// (rendered on the server with a fixed width; the embed was also checked in a browser, see the PR).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiagramEmbed } from "../src/embed/DiagramEmbed";
import { diagramBounds, EMBED_MAX_HEIGHT, EMBED_MIN_HEIGHT, embedHeight } from "../src/embed/embed-size";
import { systemDiagram } from "./fixtures";

describe("embed sizing", () => {
  it("bounds every placed node and frame", () => {
    // web at (100,0); the server frame reaches x 520; db at y 400 plus a card's 56.
    expect(diagramBounds(systemDiagram())).toEqual({ x: 100, y: 0, w: 420, h: 456 });
    expect(diagramBounds({ ...systemDiagram(), nodes: [], groups: [] })).toBeNull();
  });

  it("is as high as the diagram fitted to the width, within the limits", () => {
    const doc = systemDiagram();
    // 420 wide in 500 px: zoom (500 - 80) / 420 = 1, so 456 + 80, capped at the maximum.
    expect(embedHeight(doc, 500)).toBe(EMBED_MAX_HEIGHT);
    // 260 px: zoom 180 / 420, 456 * 0.43 + 80 = 275.
    expect(embedHeight(doc, 260)).toBe(275);
    expect(embedHeight({ ...doc, nodes: [], groups: [] }, 800)).toBe(EMBED_MIN_HEIGHT);
    const row = { ...doc, nodes: [doc.nodes[0]!], groups: [], edges: [] };
    expect(embedHeight(row, 800)).toBe(EMBED_MIN_HEIGHT);
  });
});

describe("DiagramEmbed", () => {
  const render = (props: Partial<Parameters<typeof DiagramEmbed>[0]> = {}) =>
    renderToStaticMarkup(<DiagramEmbed doc={systemDiagram()} title="System overview" openHref={(sel) => `#open${sel ? `/${sel.kind}=${sel.id}` : ""}`} width={700} {...props} />);

  it("draws the read-only canvas with the title and a link to open the diagram, without a minimap", () => {
    const html = render();
    expect(html).toContain('class="dg-embed"');
    expect(html.match(/class="dg-card[ "]/g)).toHaveLength(4);
    expect(html).toContain('<span class="dg-embed-title">System overview</span>');
    expect(html).toContain('<a class="dg-embed-open" href="#open">Open diagram</a>');
    expect(html).toMatch(/class="dg-embed-stage"[^>]*style="height:480px"/);
  });

  it("shows the caption, and opens on the node a #node= names", () => {
    const html = render({ caption: "How requests flow", focus: { kind: "node", id: "api" } });
    expect(html).toContain("How requests flow");
    expect(html).toContain('href="#open/node=api">Open diagram at node &quot;api&quot;</a>');
    expect(html).toMatch(/react-flow__node-card[^"]*selected/);
  });

  it("says when the named node isn't in the diagram", () => {
    const html = render({ focus: { kind: "node", id: "queue" } });
    expect(html).toContain("This diagram has no node &quot;queue&quot;.");
    expect(html).toContain('href="#open">Open diagram</a>');
  });
});
