import { embeddedDocLinks } from "../markdown/embeds.js";
import type { DocReadContext } from "./doc-kind.js";
import { parseDocLink } from "./doc-link.js";

/** A doc a markdown page embeds (`![caption](doc://...)`), as `get_doc` lists it under `embeds`. */
export interface DocEmbedDTO {
  /** The link in its readable form (`doc://arch/system-overview#node=api`), or as written when it names nothing. */
  uri: string;
  /** The embedded doc's kind (`diagram`, `markdown`, `file`, ...), or null when it is missing. */
  kind: string | null;
  /** The embedded doc's title, or null when it is missing. */
  title: string | null;
  /** Present when the link names no doc (or no part of it, for a `#fragment`). */
  missing?: true;
}

/**
 * The docs a markdown page embeds, described for agents: the web app draws an embedded diagram
 * inline (diagram.md §6), while an agent reading the page sees only the link, so `get_doc` names
 * each embed with its doc's kind and title, and an agent knows to read it (a diagram with
 * `get_diagram`). Kind-agnostic: any doc can be embedded, and the kind is read from Docs' own
 * table. A link that doesn't parse is left out (the renderer shows it as text). One link registry
 * read, plus one query for the kinds.
 */
export async function describeEmbeds(content: string, context: DocReadContext): Promise<DocEmbedDTO[]> {
  const uris = embeddedDocLinks(content).filter((uri) => {
    try {
      context.links.parse(uri);
      return parseDocLink(uri).target.type !== "collection";
    } catch {
      return false;
    }
  });
  if (!uris.length) return [];
  const described = await context.links.describe(uris, context.db);
  const idOf = (stable: string | null) => {
    if (!stable) return null;
    const { target } = parseDocLink(stable);
    return target.type === "path-id" || target.type === "id" ? target.id : null;
  };
  const ids = [...new Set(uris.map((u) => idOf(described.get(u)?.stable ?? null)).filter((id): id is string => id !== null))];
  const rows = ids.length ? await context.db.selectFrom("docs").select(["id", "kind", "title"]).where("id", "in", ids).execute() : [];
  const docs = new Map(rows.map((r: { id: string; kind: string; title: string }) => [r.id, r]));
  const seen = new Set<string>();
  const out: DocEmbedDTO[] = [];
  for (const uri of uris) {
    const d = described.get(uri);
    const doc = d?.exists ? docs.get(idOf(d.stable) ?? "") : undefined;
    const entry: DocEmbedDTO = doc && d?.readable ? { uri: d.readable, kind: doc.kind, title: doc.title } : { uri, kind: null, title: null, missing: true };
    // Two spellings of one embed (`doc://ARCH/Overview` and `doc://arch/overview`) are listed once.
    if (seen.has(entry.uri)) continue;
    seen.add(entry.uri);
    out.push(entry);
  }
  return out;
}
