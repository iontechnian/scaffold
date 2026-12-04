import type { DiagramDocument, DiagramEdge, DiagramGroup, DiagramNode } from "../model/diagram.types.js";
import { exportShape } from "./mermaid-shapes.js";
import { encodeMermaidText, toMermaidId } from "./mermaid-text.js";
import type { OutlineHeader, OutlineLinks } from "./outline.js";

const INDENT = "  ";
/** The one kind the export draws as a shape (`exportShape`). */
const exportShapeKind = "database";

/**
 * A diagram as a Mermaid flowchart (diagram.md §5, decisions.md D56), for pasting into a PR or a
 * markdown page; `get_diagram` with `format: "mermaid"` returns it. Pure, like the outline: links
 * come already described, and are written in their readable form.
 *
 * Nodes, edges, labels and groups (as nested subgraphs) are Mermaid syntax; a node of kind
 * `database` is a cylinder, so its kind needs no comment. What Mermaid has no syntax for (kinds, descriptions, links, tags, an
 * edge's id and kind, a group's description) is written as `%%` comments just above the thing it
 * belongs to, so nothing is dropped silently; the import reads none of it back. Ids Mermaid can't
 * read as written ("token-store", "end") are written with "_" in place of the other characters, and
 * the comment names the diagram's id. Layout isn't exported: Mermaid lays out by itself.
 */
export function diagramMermaid(doc: DiagramDocument, header?: OutlineHeader, links: OutlineLinks = new Map()): string {
  const lines = ["flowchart TD"];
  if (header) lines.push(`${INDENT}%% ${header.title} (${header.uri}), version ${header.version}`);

  const taken = new Set<string>();
  const ids = new Map<string, string>();
  for (const item of [...doc.groups, ...doc.nodes]) ids.set(item.id, toMermaidId(item.id, taken));
  const groupIds = new Set(doc.groups.map((g) => g.id));
  const nodesIn = new Map<string | null, DiagramNode[]>();
  for (const n of doc.nodes) push(nodesIn, n.group !== undefined && groupIds.has(n.group) ? n.group : null, n);
  const groupsIn = new Map<string | null, DiagramGroup[]>();
  for (const g of doc.groups) push(groupsIn, g.parent !== undefined && groupIds.has(g.parent) ? g.parent : null, g);

  const shownLinks = (uris: string[] | undefined) => (uris ?? []).map((u) => links.get(u)?.shown ?? u).join(", ");
  const writeNode = (node: DiagramNode, depth: number) => {
    const pad = INDENT.repeat(depth);
    const id = ids.get(node.id)!;
    const notes = [
      id !== node.id ? `id ${node.id}` : null,
      // A database is a cylinder, which the import reads back as kind database: no comment needed.
      node.kind && node.kind !== exportShapeKind ? `kind ${node.kind}` : null,
      node.tags?.length ? `tags ${node.tags.join(", ")}` : null,
      node.links?.length ? `links ${shownLinks(node.links)}` : null,
    ].filter((x): x is string => x !== null);
    lines.push(...comments(pad, `node ${id}`, notes, node.description));
    const shape = exportShape(node.kind);
    lines.push(`${pad}${id}${shape.open}"${encodeMermaidText(node.label)}"${shape.close}`);
  };
  const seen = new Set<string>();
  const writeGroup = (group: DiagramGroup, depth: number) => {
    if (seen.has(group.id)) return; // a stored cycle (validation refuses one): never loop
    seen.add(group.id);
    const pad = INDENT.repeat(depth);
    const id = ids.get(group.id)!;
    lines.push(...comments(pad, `group ${id}`, id !== group.id ? [`id ${group.id}`] : [], group.description));
    lines.push(`${pad}subgraph ${id}["${encodeMermaidText(group.label)}"]`);
    for (const node of nodesIn.get(group.id) ?? []) writeNode(node, depth + 1);
    for (const child of groupsIn.get(group.id) ?? []) writeGroup(child, depth + 1);
    lines.push(`${pad}end`);
  };
  for (const group of groupsIn.get(null) ?? []) writeGroup(group, 1);
  for (const group of doc.groups) if (!seen.has(group.id)) writeGroup(group, 1);
  for (const node of nodesIn.get(null) ?? []) writeNode(node, 1);

  for (const edge of doc.edges) {
    const notes = [`id ${edge.id}`, edge.kind ? `kind ${edge.kind}` : null, edge.links?.length ? `links ${shownLinks(edge.links)}` : null].filter((x): x is string => x !== null);
    // An edge's id alone isn't worth a comment line; with anything else, the id says which edge it is.
    if (notes.length > 1 || edge.description) lines.push(...comments(INDENT, `edge`, notes, edge.description));
    lines.push(`${INDENT}${edgeLine(edge, ids)}`);
  }
  return lines.join("\n");
}

function edgeLine(edge: DiagramEdge, ids: Map<string, string>): string {
  const arrow = edge.bidirectional ? "<-->" : "-->";
  const label = edge.label ? `|"${encodeMermaidText(edge.label)}"|` : "";
  return `${ids.get(edge.from) ?? edge.from} ${arrow}${label} ${ids.get(edge.to) ?? edge.to}`;
}

/** The `%%` lines above a node, edge or group: what Mermaid can't show, then the description line by line. */
function comments(pad: string, what: string, notes: string[], description: string | undefined): string[] {
  const out: string[] = [];
  if (notes.length) out.push(`${pad}%% ${what}: ${notes.join("; ").replace(/\r?\n/g, " ")}`);
  if (description?.trim()) {
    out.push(`${pad}%% ${what} description:`);
    for (const line of description.trim().split(/\r?\n/)) out.push(line.trim() ? `${pad}%%   ${line}` : `${pad}%%`);
  }
  return out;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
