/**
 * ```` ```mermaid ```` blocks in pages (docs.md §10.5, decisions.md D101): drawn in the browser only,
 * by the `mermaid` library, loaded on the first page that has one (its own chunks, so other pages
 * pay nothing). Shared by the reading view (`useMermaidBlocks`) and the live preview's revealed
 * widget, so both draw from one cache.
 */

/** The placeholder's attribute holding the block's source (mermaid-markdown.ts). */
export const MERMAID_ATTR = "data-mermaid";

/** Whether a fenced code block's info string makes it a Mermaid block (its first word is `mermaid`). */
export const isMermaidInfo = (info: string | undefined) => (info ?? "").trim().split(/\s+/)[0]!.toLowerCase() === "mermaid";

/** The app's theme, which Mermaid draws with. */
export type MermaidTheme = "light" | "dark";

/** A drawn diagram, or why it couldn't be drawn (Mermaid's message: the line, a caret and what it expected). */
export type MermaidResult = { svg: string } | { error: string };

/**
 * The root id every diagram is drawn with, swapped for a unique one where it is shown (`withId`),
 * so one cached drawing can be shown twice on a page without the two sharing marker and style ids.
 */
const DRAW_ID = "scaffold-mermaid-svg";
let ids = 0;

/** The drawing with ids of its own (`mmd-<n>`), for one place on the page. */
export function withId(svg: string): string {
  return svg.replaceAll(DRAW_ID, `mmd-${++ids}`);
}

/** How many drawings are kept (source and theme); the oldest go first. */
const CACHE_SIZE = 64;
const cache = new Map<string, MermaidResult>();
const key = (source: string, theme: MermaidTheme) => `${theme}\n${source}`;

/** The drawing already made for this source and theme, if any. */
export function cachedMermaid(source: string, theme: MermaidTheme): MermaidResult | undefined {
  return cache.get(key(source, theme));
}

type MermaidModule = typeof import("mermaid");
let loading: Promise<MermaidModule> | null = null;

/** The library, imported on first use; a failed import (a stale chunk, the network) is tried again next time. */
function loadMermaid(): Promise<MermaidModule> {
  loading ??= import("mermaid").then(
    (m) => {
      m.default.initialize({ startOnLoad: false, securityLevel: "strict" });
      return m;
    },
    (e: unknown) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}

/** Mermaid's error codes that are about the diagram's text, so drawing it again would fail the same way. */
const DIAGRAM_ERRORS: ReadonlySet<string> = new Set(["SYNTAX", "SEMANTIC", "UNSUPPORTED_DIAGRAM", "LIMIT"]);

/** The drawing named for screen readers ("flowchart diagram") unless its source gave it a title (`accTitle`). */
function labelled(svg: string, diagramType: string): string {
  const root = svg.slice(0, svg.indexOf(">"));
  if (/\saria-label(?:ledby)?=/.test(root)) return svg;
  const name = diagramType.replace(/-v\d+$/, "").replace(/[^\w -]/g, "");
  return svg.replace(/^<svg\b/, `<svg aria-label="${name} diagram"`);
}

/**
 * Draws a diagram (`securityLevel: "strict"`, which checks the SVG is inert: no script, event
 * handlers, HTML labels or `javascript:` links; D101). A diagram Mermaid refuses for what it says
 * (`DIAGRAM_ERRORS`) comes back as its message, cached like a drawing. Anything else (the library or
 * a diagram type's chunk failing to load, Mermaid's own INTERNAL or NOT_LOADED errors) is thrown and
 * not cached, so `EmbedBoundary` shows the source and the next render tries again.
 */
export async function renderMermaid(source: string, theme: MermaidTheme): Promise<MermaidResult> {
  const k = key(source, theme);
  const hit = cache.get(k);
  if (hit) return hit;
  const { default: mermaid, MermaidError } = await loadMermaid();
  let result: MermaidResult;
  try {
    const { svg, diagramType } = await mermaid.render(DRAW_ID, source, { config: { theme: theme === "dark" ? "dark" : "default" } });
    result = { svg: labelled(svg, diagramType) };
  } catch (e) {
    // Not about the diagram (a failed load, an internal error): not cached, EmbedBoundary shows the source.
    if (!(e instanceof MermaidError) || !DIAGRAM_ERRORS.has(e.code)) throw e;
    result = { error: e.message };
  }
  cache.delete(k);
  cache.set(k, result);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return result;
}
