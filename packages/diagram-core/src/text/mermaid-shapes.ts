/**
 * The Mermaid flowchart node shapes the import reads (decisions.md D56), longest opening first so
 * `([` is tried before `(`. A shape whose meaning is obvious suggests a node `kind`: a cylinder is a
 * database. Every other shape is drawn the same on the canvas, so it imports as a plain node. The
 * export writes a node of kind `database` as a cylinder and every other node as a rectangle.
 */
export interface MermaidShape {
  open: string;
  /** What may close it; Mermaid's trapezoids close with either slash. */
  close: readonly string[];
  /** The kind this shape suggests, when it's obvious. */
  kind?: string;
}

export const MERMAID_SHAPES: readonly MermaidShape[] = [
  { open: "(((", close: [")))"] },
  { open: "([", close: ["])"] },
  { open: "[(", close: [")]"], kind: "database" },
  { open: "[[", close: ["]]"] },
  { open: "((", close: ["))"] },
  { open: "{{", close: ["}}"] },
  { open: "[/", close: ["/]", "\\]"] },
  { open: "[\\", close: ["\\]", "/]"] },
  { open: "[", close: ["]"] },
  { open: "(", close: [")"] },
  { open: "{", close: ["}"] },
  { open: ">", close: ["]"] },
];

/** The opening and closing brackets the export writes for a node of this kind. */
export function exportShape(kind: string | undefined): { open: string; close: string } {
  return kind === "database" ? { open: "[(", close: ")]" } : { open: "[", close: "]" };
}
