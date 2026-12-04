import type { DiagramDocument } from "@scaffold/diagram-core";

/**
 * A readable id for something new, made from its label ("Auth service" -> "auth-service") and kept
 * unique across nodes, edges and groups ("auth-service-2"), within the id rule (decisions.md D51:
 * 1 to 64 letters, digits, `_`, `.` or `-`, starting with a letter or digit). Agents read these ids.
 */
export function newId(doc: DiagramDocument, label: string, fallback = "node"): string {
  const base =
    label
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9_.-]+/g, "-")
      .replace(/^[^a-z0-9]+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || fallback;
  const used = new Set([...doc.nodes, ...doc.edges, ...doc.groups].map((x) => x.id));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}
