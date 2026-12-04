import type { Db, LinkRegistry } from "@scaffold/platform-core";
import type { DiagramDocument } from "../model/diagram.types.js";
import type { OutlineLink } from "./outline.js";

/** Every link a diagram's nodes and edges hold, once each, in document order. */
export function diagramLinks(doc: DiagramDocument): string[] {
  const out = new Set<string>();
  for (const item of [...doc.nodes, ...doc.edges]) for (const link of item.links ?? []) out.add(link);
  return [...out];
}

/**
 * Describes a diagram's links for reading (the outline, the JSON form): each one's readable form and
 * title, and whether its object is missing (platform.md §5). One registry read per scheme. Reading
 * never fails over a link: one the registry can't parse (a scheme no loaded module owns, say) is
 * shown as stored and flagged missing, since nothing it names can be found.
 */
export async function describeDiagramLinks(uris: readonly string[], links: LinkRegistry, db: Db<any>): Promise<Map<string, OutlineLink>> {
  const out = new Map<string, OutlineLink>();
  const readable: string[] = [];
  for (const uri of uris) {
    try {
      links.parse(uri);
      readable.push(uri);
    } catch {
      out.set(uri, { shown: uri, title: null, missing: true });
    }
  }
  if (!readable.length) return out;
  for (const [uri, d] of await links.describe(readable, db)) {
    out.set(uri, { shown: d.readable ?? uri, title: d.title, missing: d.exists === false });
  }
  return out;
}
