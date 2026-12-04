/**
 * Text inside Mermaid labels (decisions.md D56). Mermaid writes characters a label can't hold as
 * entity codes (`#quot;`, `#35;`) and line breaks as `<br>`; the import decodes them and the export
 * writes every label quoted, encoded the same way, so labels round-trip.
 */

const NAMED: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " ", num: "#" };

/** A label as Mermaid wrote it, as plain text: entity codes decoded, `<br>` as a line break. */
export function decodeMermaidText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/#(\d+|[A-Za-z]+);/g, (whole, code: string) => {
      if (/^\d+$/.test(code)) {
        const n = Number(code);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
      }
      return NAMED[code.toLowerCase()] ?? whole;
    });
}

/**
 * Plain text as the inside of a quoted Mermaid label. "<" is written as `#lt;`, so a literal `<br>`
 * in a label comes back as text rather than as a line break.
 */
export function encodeMermaidText(text: string): string {
  return text
    .replace(/#(?=\d+;|[A-Za-z]+;)/g, "#35;")
    .replace(/"/g, "#quot;")
    .replace(/</g, "#lt;")
    .replace(/\r?\n/g, "<br>");
}

/**
 * Words Mermaid (or the import, which refuses title and accessibility lines) reads as syntax at the
 * start of a statement, so they can't be a node or subgraph id as written.
 */
const RESERVED = new Set(["end", "graph", "flowchart", "subgraph", "direction", "style", "classDef", "class", "click", "linkStyle", "default", "title", "accTitle", "accDescr"]);

/** The longest diagram id (`DIAGRAM_ID`), which an exported id must stay within to import back. */
const MAX_ID = 64;

/** An id Mermaid reads as an id: letters, digits and "_", and not one of its keywords. */
export const MERMAID_ID = /^[A-Za-z0-9_]+$/;

export function isMermaidId(id: string): boolean {
  return MERMAID_ID.test(id) && !RESERVED.has(id);
}

/**
 * A diagram id as a Mermaid id: as it is when Mermaid can read it, else with every other character
 * as "_" (and "_" added after a keyword), made unique against `taken`, which it is added to. The
 * result stays within a diagram id's 64 characters (a "_2" suffix shortens the id before it), so
 * the import reads it back.
 */
export function toMermaidId(id: string, taken: Set<string>): string {
  let base = isMermaidId(id) ? id : id.replace(/[^A-Za-z0-9_]/g, "_");
  if (RESERVED.has(base)) base += "_";
  let out = base;
  for (let n = 2; taken.has(out); n++) {
    const suffix = `_${n}`;
    out = `${base.slice(0, MAX_ID - suffix.length)}${suffix}`;
  }
  taken.add(out);
  return out;
}
