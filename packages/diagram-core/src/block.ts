import { type BlockKind, type BlockReadContext, docUri, embedTarget, embedTargets, type ParsedBlock, type ResolvedBlock } from "@scaffold/docs-core";
import { parseDiagram } from "./model/diagram.parse.js";
import type { DiagramDocument } from "./model/diagram.types.js";
import { describeDiagramLinks, diagramLinks } from "./text/diagram-links.js";
import { diagramOutline } from "./text/outline.js";

/** The most of a diagram's outline a page's `get_doc` carries per block (docs.md §10.3). */
export const BLOCK_OUTLINE_CHARS = 2_000;

/** What `parse` keeps of a diagram embed: its link as written and the node it centres on. */
interface DiagramEmbed {
  uri: string;
  node: string | null;
}

/**
 * The `diagram` block kind (docs/suite/docs.md §10, decisions.md D100): an embed of a diagram in a
 * markdown page, `![Caption](doc://arch/doc_...)`, whoever owns the diagram. Its id is the link's
 * target as written (`doc_...`, or the slug), which Docs numbers `-2`, `-3` when the same diagram
 * is embedded again. `get_doc` resolves it to the diagram's title, counts, whether this page owns it
 * and its outline (cut to `BLOCK_OUTLINE_CHARS`); `search_docs` matches a page's owned diagrams by
 * their `searchText`. Contributed to Docs as `DocsNeeds.blocks` (`diagramBlockKinds`), so docs-core
 * never imports diagram-core (D51).
 */
export const diagramBlockKind: BlockKind = {
  name: "diagram",
  match: { embedOf: "diagram" },
  description:
    "A diagram drawn on the page: an embed ![Title](doc://KEY/doc_...) of a diagram doc, optionally with #node=<id>. Make one the page owns with create_diagram `page`, which appends its embed; edit it with edit_diagram.",
  parse(source) {
    const uri = source.target ?? "";
    const target = embedTarget(uri);
    const hash = uri.indexOf("#");
    const node = hash < 0 ? null : (/^node=(.+)$/.exec(uri.slice(hash + 1))?.[1] ?? null);
    const data: DiagramEmbed = { uri, node };
    return {
      ...source,
      id: target === null ? null : "id" in target ? target.id : target.slug,
      fields: { uri, ...(node !== null ? { node } : {}) },
      data,
    };
  },
  async resolve(blocks, context) {
    return resolveDiagramBlocks(blocks, context);
  },
  describe(block) {
    const c = block.content;
    if (!c) return `diagram: ${(block.fields?.uri as string | undefined) ?? block.target ?? ""}`;
    if (c.missing) return `diagram: ${c.uri} (missing)`;
    if (c.content_problem) return `diagram: ${c.title} (${c.uri}), can't be read`;
    const n = (k: string, one: string, many: string) => `${c[k] as number} ${(c[k] as number) === 1 ? one : many}`;
    return `diagram: ${c.title} (${c.uri}), ${n("nodes", "node", "nodes")}, ${n("edges", "edge", "edges")}${c.owned ? "" : ", not owned by this page"}`;
  },
  searchText(content) {
    let doc: DiagramDocument;
    try {
      doc = parseDiagram(content ?? "");
    } catch {
      return null;
    }
    const parts = [...doc.groups, ...doc.nodes, ...doc.edges].flatMap((item) => [("label" in item ? item.label : undefined) ?? "", item.description ?? ""]);
    return parts.filter(Boolean).join("\n");
  },
};

/** The kinds diagram-core adds to Docs' markdown pages: one list, passed as `DocsNeeds.blocks`. */
export const diagramBlockKinds: readonly BlockKind[] = [diagramBlockKind];

/** The diagrams a page's blocks embed, read together: one lookup of the targets, one of their content, one registry read for their links. */
async function resolveDiagramBlocks(blocks: ParsedBlock[], context: BlockReadContext): Promise<ResolvedBlock[]> {
  const uris = blocks.map((b) => (b.data as DiagramEmbed).uri);
  const targets = await embedTargets(context.db, uris);
  const ids = [...new Set([...targets.values()].filter((t) => t.kind === "diagram").map((t) => t.id))];
  const rows: { id: string; content: string | null; version: number }[] = ids.length ? await context.db.selectFrom("docs").select(["id", "content", "version"]).where("id", "in", ids).execute() : [];
  const docs = new Map<string, { doc: DiagramDocument | Error; version: number }>();
  for (const r of rows) {
    try {
      docs.set(r.id, { doc: parseDiagram(r.content ?? ""), version: r.version });
    } catch (e) {
      docs.set(r.id, { doc: e as Error, version: r.version });
    }
  }
  const allLinks = [...docs.values()].flatMap(({ doc }) => (doc instanceof Error ? [] : diagramLinks(doc)));
  const links = await describeDiagramLinks([...new Set(allLinks)], context.links, context.db);
  return blocks.map((b) => {
    const { uri: written, node } = b.data as DiagramEmbed;
    const t = targets.get(written);
    const stored = t ? docs.get(t.id) : undefined;
    if (!t || !stored) return { ...b, content: { uri: written, missing: true } };
    const uri = docUri(t.key, t.slug);
    const base = { uri, title: t.title, owned: context.page !== null && t.owner_id === context.page.id };
    if (stored.doc instanceof Error) return { ...b, content: { ...base, content_problem: stored.doc.message } };
    const doc = stored.doc;
    let outline = diagramOutline(doc, { title: t.title, uri, version: stored.version }, links);
    if (outline.length > BLOCK_OUTLINE_CHARS) outline = `${outline.slice(0, BLOCK_OUTLINE_CHARS)}\n… (cut: read the rest with get_diagram "${uri}")`;
    const centred = node === null ? undefined : doc.nodes.find((n) => n.id === node);
    return {
      ...b,
      content: {
        ...base,
        nodes: doc.nodes.length,
        edges: doc.edges.length,
        groups: doc.groups.length,
        ...(node !== null ? { node, ...(centred ? { node_label: centred.label } : { node_missing: true }) } : {}),
        outline,
      },
    };
  });
}
