import type { BlockKind, ParsedBlock } from "./block-kind.js";

/** What `parse` reads of a Mermaid block: its diagram type and length, from the text alone. */
interface MermaidData {
  /** The first word of its first line that isn't blank, a `%%` comment or front matter ("sequenceDiagram", "flowchart"); null when there is none. */
  type: string | null;
  lines: number;
}

/** The diagram type: the first word after any front matter (`---` ... `---`), blank lines and `%%` comments (directives included). */
export function mermaidType(body: string): string | null {
  const lines = body.split("\n");
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && l.trim() === "---");
    i = end < 0 ? lines.length : end + 1;
  }
  for (; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith("%%")) continue;
    return line.split(/[\s;{]/)[0] || null;
  }
  return null;
}

/**
 * The `mermaid` block kind (docs/suite/docs.md §10, decisions.md D101): a ```` ```mermaid ```` fence,
 * drawn by the web app in the browser. The server has no Mermaid parser (as D56 avoided one): the
 * block is never checked on save, and reads as its type and line count, so get_doc's outline lists
 * it under its section. Search already matches its text as part of the page.
 */
export const mermaidBlockKind: BlockKind = {
  name: "mermaid",
  match: { fence: "mermaid" },
  description:
    "A Mermaid diagram drawn inline by the web app: a ```mermaid fence holding Mermaid source of any type (flowchart, sequenceDiagram, stateDiagram-v2, erDiagram, gantt, ...). Not checked on save: the reader sees Mermaid's error under the source if it doesn't parse.",
  parse(source): ParsedBlock {
    const body = source.body.replace(/\n+$/, "");
    const data: MermaidData = { type: mermaidType(body), lines: body ? body.split("\n").length : 0 };
    return { ...source, id: null, fields: { ...data }, data };
  },
  async resolve(blocks) {
    return blocks.map((b) => ({ ...b, content: { ...(b.data as MermaidData) } }));
  },
  describe(block) {
    const { type, lines } = block.data as MermaidData;
    return `mermaid: ${type ?? "empty"}, ${lines} ${lines === 1 ? "line" : "lines"}`;
  },
};
