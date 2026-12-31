// DOCS-22: Mermaid blocks in pages: the placeholder, drawing (inert under strict), errors, the cache and the live preview's widgets.
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { Marked } from "marked";
import mermaid, { MermaidError } from "mermaid";
import { describe, expect, it, vi } from "vitest";
import { blockWidgets, buildBlockWidgets } from "../src/components/docs/editor/live/block-widgets";
import { focusField } from "../src/components/docs/editor/live/focus";
import { mermaidBlocks } from "../src/components/docs/editor/live/mermaid-blocks";
import { taskBlocks } from "../src/components/docs/editor/live/task-blocks";
import { cachedMermaid, isMermaidInfo, renderMermaid, withId } from "../src/mermaid-blocks";
import { mermaidMarkdown } from "../src/mermaid-markdown";
import { taskBlockMarkdown } from "../src/task-block-markdown";

const render = (md: string) => new Marked(taskBlockMarkdown, mermaidMarkdown).parse(md, { async: false }) as string;

describe("the mermaid fence's placeholder", () => {
  it("holds the source and shows it as code until the diagram is drawn", () => {
    const html = render("Intro\n\n```mermaid\nflowchart LR\n  A --> B\n```\n");
    expect(html).toContain('<div class="mermaid-host" data-mermaid="flowchart LR\n  A --&gt; B"><pre><code>flowchart LR\n  A --&gt; B</code></pre></div>');
  });

  it("escapes the source, and leaves indented code, other fences and tasks blocks alone", () => {
    expect(render('```mermaid\nflowchart LR\n  A["<img src=x onerror=alert(1)>"]\n```')).toContain('data-mermaid="flowchart LR\n  A[&quot;&lt;img src=x onerror=alert(1)&gt;&quot;]"');
    expect(render("    mermaid\n    A --> B\n")).not.toContain("data-mermaid");
    expect(render("```mermaidx\nA\n```")).not.toContain("data-mermaid");
    expect(render("```tasks\nspace: DOCS\n```")).toContain("data-tasks");
  });

  it("reads the info string's first word, case aside", () => {
    expect(isMermaidInfo("mermaid")).toBe(true);
    expect(isMermaidInfo(" Mermaid title")).toBe(true);
    expect(isMermaidInfo("mmd")).toBe(false);
    expect(isMermaidInfo(undefined)).toBe(false);
  });
});

/** Whether the markup holds anything that could run: a script, an event handler, an HTML element, a script URL. */
function runnable(svg: string): string | null {
  const tag = svg.match(/<(script|foreignObject|img|iframe|object|embed)\b/i);
  if (tag) return tag[0];
  const handler = svg.match(/<[^>]*\son[a-z]+\s*=/i);
  if (handler) return handler[0];
  const url = svg.match(/(?:href|src)\s*=\s*["']?\s*(?:javascript|data:text|vbscript):/i);
  return url ? url[0] : null;
}

describe("drawing a diagram", () => {
  it("draws the svg and caches it by source and theme", async () => {
    const source = "flowchart LR\n  A --> B";
    const light = await renderMermaid(source, "light");
    expect("svg" in light && light.svg).toMatch(/^<svg/);
    expect(cachedMermaid(source, "light")).toBe(light);
    expect(cachedMermaid(source, "dark")).toBeUndefined();
    const dark = await renderMermaid(source, "dark");
    expect(dark).not.toEqual(light);
    expect(await renderMermaid(source, "light")).toBe(light);
  });

  it("gives each place a drawing is shown ids of its own", async () => {
    const r = await renderMermaid("flowchart LR\n  A --> B", "light");
    const svg = "svg" in r ? r.svg : "";
    const [a, b] = [withId(svg), withId(svg)];
    expect(a).not.toBe(b);
    expect(a).not.toContain("scaffold-mermaid-svg");
  });

  it("returns Mermaid's message for bad syntax, never its error drawing", async () => {
    const r = await renderMermaid("flowchart LR\n  A -->", "light");
    expect(r).toEqual({ error: expect.stringContaining("line 2") });
    expect(JSON.stringify(r)).not.toContain("<svg");
  });

  it("throws a failure that isn't about the diagram, uncached, so the next render tries again", async () => {
    const source = "flowchart LR\n  Retry --> Me";
    const render = vi.spyOn(mermaid, "render");
    render.mockRejectedValueOnce(new MermaidError("INTERNAL", "Diagram \"flowchart\" failed to load: network"));
    await expect(renderMermaid(source, "light")).rejects.toThrow("failed to load");
    expect(cachedMermaid(source, "light")).toBeUndefined();
    render.mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"));
    await expect(renderMermaid(source, "light")).rejects.toThrow(TypeError);
    expect(cachedMermaid(source, "light")).toBeUndefined();
    render.mockRestore();
    const drawn = await renderMermaid(source, "light");
    expect(drawn).toHaveProperty("svg");
    expect(cachedMermaid(source, "light")).toBe(drawn);
  });

  it("keeps malicious sources inert: no handlers, HTML labels, script links or callbacks", async () => {
    const sources = [
      'flowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B["<script>alert(1)</script>"]\n  click A call alert()\n  click B "javascript:alert(1)"',
      'flowchart LR\n  A --> B\n  click A callback "tooltip"\n  click B href "javascript:alert(1)"',
      '%%{init: {"securityLevel": "loose", "flowchart": {"htmlLabels": true}}}%%\nflowchart LR\n  A["<b onmouseover=alert(1)>x</b>"] --> B\n  click A call alert()',
      "---\nconfig:\n  securityLevel: loose\n---\nsequenceDiagram\n  Alice->>Bob: <img src=x onerror=alert(1)>",
      'classDiagram\n  class A["<svg onload=alert(1)>"]\n  link A "javascript:alert(1)"',
    ];
    for (const source of sources) {
      const r = await renderMermaid(source, "light");
      expect(r, source).toHaveProperty("svg");
      expect(runnable((r as { svg: string }).svg), source).toBeNull();
    }
  });
});

describe("the live preview's mermaid blocks", () => {
  function stateOf(doc: string, cursor: number) {
    const state = EditorState.create({
      doc,
      selection: EditorSelection.cursor(cursor),
      extensions: [markdown({ base: markdownLanguage }), focusField.init(() => true), blockWidgets.of(taskBlocks), blockWidgets.of(mermaidBlocks)],
    });
    ensureSyntaxTree(state, doc.length, 5000);
    return state;
  }
  const widgets = (state: EditorState) => {
    const out: { from: number; to: number; name: string; source?: string }[] = [];
    buildBlockWidgets(state).between(0, state.doc.length, (from, to, d) => {
      const w = d.spec.widget;
      out.push({ from, to, name: w.constructor.name, ...(w.constructor.name === "MermaidPreviewWidget" ? { source: w.source } : {}) });
    });
    return out;
  };
  const doc = "Intro\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```tasks\nspace: DOCS\n```\n";

  it("draws a mermaid fence as its diagram off the cursor, beside a tasks fence", () => {
    expect(widgets(stateOf(doc, 0))).toEqual([
      { from: 7, to: 44, name: "MarkdownWidget" },
      { from: 46, to: 70, name: "MarkdownWidget" },
    ]);
  });

  it("shows the source with the live diagram under it while the cursor is in it", () => {
    expect(widgets(stateOf(doc, doc.indexOf("A -->")))).toEqual([
      { from: 44, to: 44, name: "MermaidPreviewWidget", source: "flowchart LR\n  A --> B" },
      { from: 46, to: 70, name: "MarkdownWidget" },
    ]);
  });

  it("reads a quoted fence without its markers", () => {
    const quoted = "> ```mermaid\n> flowchart LR\n>   A --> B\n> ```\n";
    expect(widgets(stateOf(quoted, quoted.indexOf("A")))).toEqual([{ from: quoted.length - 1, to: quoted.length - 1, name: "MermaidPreviewWidget", source: "flowchart LR\n  A --> B" }]);
  });
});
