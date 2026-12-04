import { invalid } from "@scaffold/platform-core/errors";
import type { DiagramDocument } from "./diagram.types.js";

/**
 * The rules across a schema-checked document (docs/suite/diagram.md §2), throwing VALIDATION on the
 * first broken one with a hint that names the bad id:
 *
 * - ids are unique across nodes, edges and groups, so an id names one thing;
 * - edges go from and to existing nodes;
 * - a node's group and a group's parent exist, and groups don't nest in a cycle;
 * - layout entries belong to an existing node, group or edge (removing one removes its layout).
 *
 * A node or group without a layout entry is fine: it gets placed (diagram.md §4).
 */
export function validateDiagram(doc: DiagramDocument): void {
  const seen = new Map<string, string>();
  const claim = (what: string, id: string) => {
    const taken = seen.get(id);
    if (taken) throw invalid(`The id "${id}" is used by ${taken} and ${what}.`, `Give the ${what} another id: ids are unique across a diagram's nodes, edges and groups.`);
    seen.set(id, what);
  };
  for (const n of doc.nodes) claim("a node", n.id);
  for (const g of doc.groups) claim("a group", g.id);
  for (const e of doc.edges) claim("an edge", e.id);

  const nodes = new Set(doc.nodes.map((n) => n.id));
  const groups = new Map(doc.groups.map((g) => [g.id, g]));
  for (const e of doc.edges) {
    for (const end of ["from", "to"] as const) {
      if (!nodes.has(e[end])) {
        throw invalid(`Edge "${e.id}" goes ${end} "${e[end]}", which isn't a node of this diagram.`, `Add a node with id "${e[end]}", or point edge "${e.id}" at one of: ${list(nodes)}.`);
      }
    }
  }
  for (const n of doc.nodes) {
    if (n.group !== undefined && !groups.has(n.group)) {
      throw invalid(`Node "${n.id}" is in group "${n.group}", which isn't a group of this diagram.`, `Add a group with id "${n.group}", or leave out node "${n.id}"'s group${groups.size ? ` or use one of: ${list(groups.keys())}` : ""}.`);
    }
  }
  for (const g of doc.groups) {
    if (g.parent !== undefined && !groups.has(g.parent)) {
      throw invalid(`Group "${g.id}" is inside group "${g.parent}", which isn't a group of this diagram.`, `Add a group with id "${g.parent}", or leave out group "${g.id}"'s parent.`);
    }
  }
  for (const g of doc.groups) {
    const path = [g.id];
    for (let p = g.parent; p !== undefined; p = groups.get(p)!.parent) {
      path.push(p);
      if (p === g.id) throw invalid(`Groups nest in a cycle: ${path.join(" -> ")}.`, `Take group "${g.id}" out of the cycle: change or leave out its parent.`);
      if (path.length > groups.size + 1) break; // a cycle further up; it is reported from its own groups
    }
  }

  const edges = new Set(doc.edges.map((e) => e.id));
  const layoutOf = (part: "nodes" | "groups" | "edges", ids: { has(id: string): boolean }, what: string) => {
    for (const id of Object.keys(doc.layout[part])) {
      if (!ids.has(id)) throw invalid(`layout.${part} has an entry for "${id}", which isn't ${what} of this diagram.`, `Remove layout.${part}["${id}"], or add ${what} with id "${id}".`);
    }
  };
  layoutOf("nodes", nodes, "a node");
  layoutOf("groups", groups, "a group");
  layoutOf("edges", edges, "an edge");
}

/** Up to 10 ids for a hint. */
function list(ids: Iterable<string>): string {
  const all = [...ids];
  if (!all.length) return "(none yet)";
  return all.length > 10 ? `${all.slice(0, 10).join(", ")}, ...` : all.join(", ");
}
