import { type ActivityLogger, type ActorScope, type Clock, type Db, invalid, type LinkRegistry, notFound, ScaffoldError } from "@scaffold/platform-core";
import { placeNew } from "../layout/place-new.js";
import { emptyDiagram, parseDiagram } from "../model/diagram.parse.js";
import type { DiagramDocument, DiagramEdge, DiagramNode } from "../model/diagram.types.js";
import { applyOps } from "../ops/apply-ops.js";
import { describeOps } from "../ops/describe-ops.js";
import type { ApplyDiagramOpsInput } from "../ops/op.shapes.js";
import type { DiagramOp } from "../ops/op.types.js";
import { describeDiagramLinks, diagramLinks } from "../text/diagram-links.js";
import { diagramJson, type DiagramJson } from "../text/diagram-json.js";
import { diagramMermaid } from "../text/mermaid.export.js";
import { importMermaid } from "../text/mermaid.import.js";
import { diagramOutline, nodeOutline, type OutlineHeader } from "../text/outline.js";
import type { DiagramDocRow, DiagramDocsPort } from "./diagram-docs.port.js";
import type { DiagramDocCreator } from "./diagram-doc-creator.port.js";
import type { CreateDiagramInput, DiagramContentInput, GetDiagramInput } from "./diagram.shapes.js";
import { normalizeOpLinks } from "./op-links.js";

/** What `applyOps` returns: the diagram after the ops, and what they changed. */
export interface DiagramEditDTO {
  uri: string;
  stable_uri: string;
  title: string;
  /** The doc's version after the edit (unchanged when the ops changed nothing). */
  version: number;
  updated_at: string;
  /** false when the ops left the diagram as it was: nothing was written or logged. */
  changed: boolean;
  /** What changed, by label ("added nodes Auth service, Token store; connected API to Auth service"); null when nothing did. */
  summary: string | null;
  document: DiagramDocument;
}

/** `get_diagram`'s `json` form: where the diagram is, and its document without the layout (diagram.md §5). */
export interface DiagramJsonDTO {
  uri: string;
  stable_uri: string;
  title: string;
  /** Pass as `expected_version` to `edit_diagram`. */
  version: number;
  updated_at: string;
  document: DiagramJson;
  /** Links (as shown in `document`) whose object doesn't exist; left out when there are none. */
  missing_links?: string[];
}

/** `get_diagram`'s `json` form with `node`: the node and its edges both ways. */
export interface DiagramNodeJsonDTO extends Omit<DiagramJsonDTO, "document"> {
  node: DiagramNode;
  outgoing: DiagramEdge[];
  incoming: DiagramEdge[];
}

/** What `newContent` returns: the content to create a diagram doc with, and what it holds. */
export interface NewDiagramContent {
  /** The diagram document as JSON, checked, with links in their stored form and every node placed. */
  content: string;
  /** What it starts with, by label ("added nodes API, Database; connected API to Database"); null when empty. */
  summary: string | null;
}

/** What `createDiagram` returns: where the new diagram is, and what it holds. */
export interface DiagramCreatedDTO {
  uri: string;
  stable_uri: string;
  title: string;
  /** Pass as `expected_version` to `edit_diagram`. */
  version: number;
  /** What it starts with, by label; null when empty. */
  summary: string | null;
  /** The page that owns it (created with `page`), as its readable link; null for a standalone diagram. */
  owner: string | null;
  /** With `page`: the markdown that embeds it, `![Title](doc://arch/doc_...)`. */
  embed?: string;
  /** With `page`: whether `embed` was appended to the page. */
  embedded?: boolean;
  /** With `page`: the page's version now, its next `expected_version`. */
  page_version?: number;
}

/**
 * Diagram's behaviour on top of Docs (docs/suite/diagram.md §1, §3). A diagram is a doc of kind
 * `diagram`; this service reads and writes its content through the `DiagramDocsPort` Docs provides
 * (decisions.md D53), so docs-core stays unaware of diagrams beyond their kind.
 */
export class DiagramService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly docs: DiagramDocsPort | undefined,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly links: LinkRegistry,
  ) {}

  /**
   * A diagram as agents read it (diagram.md §5): by default the outline, compact text with every
   * node, group and edge; `format: "json"` its nodes, edges and groups without the layout; `node`
   * (or a `#node=<id>` on the link) one node in full with its edges. Links are shown in their
   * readable form and the ones whose object is missing are flagged.
   */
  async getDiagram(input: GetDiagramInput): Promise<string | DiagramJsonDTO | DiagramNodeJsonDTO> {
    const docs = this.port();
    const { ref, node: nodeId } = splitNodeRef(input.doc, input.node);
    const row = await docs.read(this.db, ref);
    const shown = row.uri.replace(/^doc:\/\//, "");
    this.checkKind(row);
    const doc = this.stored(row, shown, "Repair it with update_doc (content: the whole diagram document as JSON); until then get_doc returns its raw content.");
    const format = input.format ?? "outline";
    if (format === "mermaid" && nodeId !== undefined) {
      throw invalid(`The mermaid form is the whole diagram; "${nodeId}" names one node.`, 'Drop `node` (and any #node= on the link) for format "mermaid", or read the node with format "outline" or "json".');
    }
    const node = nodeId === undefined ? undefined : doc.nodes.find((n) => n.id === nodeId);
    if (nodeId !== undefined && !node) {
      throw notFound(`Node "${nodeId}" in diagram ${shown}`, `Node ids are case-sensitive. get_diagram without \`node\` lists them: ${doc.nodes.slice(0, 20).map((n) => n.id).join(", ") || "(the diagram has no nodes)"}.`);
    }
    const uris = node ? (node.links ?? []).concat(doc.edges.filter((e) => touches(e, node.id)).flatMap((e) => e.links ?? [])) : diagramLinks(doc);
    const links = await describeDiagramLinks(uris, this.links, this.db);
    const header: OutlineHeader = { title: row.title, uri: row.uri, version: row.version };
    if (format === "mermaid") return diagramMermaid(doc, header, links);
    if (format === "outline") return node ? nodeOutline(doc, node, header, links) : diagramOutline(doc, header, links);

    const json = diagramJson(doc, links);
    const missing = [...new Set(uris)].filter((u) => links.get(u)?.missing).map((u) => links.get(u)!.shown);
    const base = { uri: row.uri, stable_uri: row.stable_uri, title: row.title, version: row.version, updated_at: row.updated_at, ...(missing.length ? { missing_links: missing } : {}) };
    if (!node) return { ...base, document: json };
    return {
      ...base,
      node: json.nodes.find((n) => n.id === node.id)!,
      outgoing: json.edges.filter((e) => e.from === node.id || (e.bidirectional && e.to === node.id)),
      incoming: json.edges.filter((e) => e.to === node.id || (e.bidirectional && e.from === node.id)),
    };
  }

  /**
   * Creates a diagram doc (`create_diagram`): its content from `newContent`, the doc from Docs'
   * `createDoc` with kind "diagram" (passed in as `docs`, the scope's `svc.services.docs`), which picks
   * the slug and position and logs `doc_created`. One write (decisions.md D55). With `mermaid`, the
   * groups, nodes and edges come from the flowchart (`importMermaid`) and take the same path as
   * given ones: checked as add ops, then placed by auto layout (decisions.md D56).
   *
   * With `page`, the diagram is the page's own (docs.md §10.4): Docs' `createOwnedDoc` puts it in
   * the page's collection under the page, appends its embed (unless `embed` is false) and logs one
   * entry, "added diagram X to page Y".
   */
  async createDiagram(input: CreateDiagramInput, docs: DiagramDocCreator): Promise<DiagramCreatedDTO> {
    const { collection, title, parent, slug, mermaid, page, embed, expected_version, ...parts } = input;
    if (page !== undefined) {
      const given = [collection !== undefined && "`collection`", parent !== undefined && "`parent`", slug !== undefined && "`slug`"].filter(Boolean);
      if (given.length) {
        throw invalid(`A diagram for a page goes in the page's collection, under it, with a slug made from the page's; ${given.join(", ")} can't go with \`page\`.`, "Leave them out to draw it for the page, or leave out `page` for a standalone diagram.");
      }
    } else {
      if (collection === undefined) throw invalid("create_diagram needs `collection` (or `page`).", 'Pass `collection` (a key from list_docs, e.g. "arch") for a standalone diagram, or `page` (a page\'s link) to draw it for that page.');
      if (embed !== undefined || expected_version !== undefined) throw invalid("`embed` and `expected_version` go with `page`.", "Pass `page` to draw the diagram for a page, or leave them out.");
    }
    if (mermaid !== undefined && (parts.groups?.length || parts.nodes?.length || parts.edges?.length)) {
      throw invalid("create_diagram takes either a Mermaid flowchart or groups, nodes and edges, not both.", "Send `mermaid` alone, then add more with edit_diagram; or leave `mermaid` out.");
    }
    const { content, summary } = await this.newContent(mermaid === undefined ? parts : fromMermaid(mermaid));
    if (page !== undefined) {
      const doc = await docs.createOwnedDoc({ page, title, kind: "diagram", content, embed, expected_version });
      return { uri: doc.uri, stable_uri: doc.stable_uri, title: doc.title, version: doc.version, summary, owner: doc.page, embed: doc.embed, embedded: doc.embedded, page_version: doc.page_version };
    }
    const doc = await docs.createDoc({ collection: collection!, title, parent, slug, kind: "diagram", content });
    return { uri: doc.uri, stable_uri: doc.stable_uri, title: doc.title, version: doc.version, summary, owner: null };
  }

  /**
   * The content of a new diagram (`createDiagram`): the given groups, nodes and edges applied to an
   * empty diagram as add ops (so they are checked exactly as `edit_diagram`'s are, links included),
   * then placed.
   */
  async newContent(input: DiagramContentInput): Promise<NewDiagramContent> {
    const ops: DiagramOp[] = [
      ...(input.groups ?? []).map((g) => ({ op: "add_group" as const, ...g })),
      ...(input.nodes ?? []).map((n) => ({ op: "add_node" as const, ...n })),
      ...(input.edges ?? []).map((e) => ({ op: "add_edge" as const, ...e })),
    ];
    const before = emptyDiagram();
    if (!ops.length) return { content: JSON.stringify(before), summary: null };
    const applied = applyOps(before, await normalizeOpLinks(ops, this.links, this.db));
    if (!applied.ok) throw applied.error;
    const document = await placeNew(applied.document);
    return { content: JSON.stringify(document), summary: describeOps(before, applied.document, applied.ops) || null };
  }

  /**
   * Applies ops to a diagram in one transaction (decisions.md D16): reads it, checks
   * `expected_version` (CONFLICT when it has moved on), applies the ops all or nothing (`applyOps`,
   * which validates the result), stores the canonical document with the version bumped, and logs one
   * activity entry that says what changed by label. Ops that change nothing write and log nothing.
   *
   * Between applying and storing, `placeNew` (DIAG-3, decisions.md D52) gives a position to every
   * node and group the layout lacks, without moving anything that has one (D53). The summary
   * describes the ops only, not that placement.
   */
  async applyOps(input: ApplyDiagramOpsInput): Promise<DiagramEditDTO> {
    const docs = this.port();
    if (input.doc.includes("#")) {
      throw invalid(
        `"${input.doc}" points into a diagram (the part after #); ops apply to the whole diagram.`,
        "Drop the #node=... (or #edge=...) part from doc and name the node, edge or group by id in each op.",
      );
    }
    return this.db.transaction().execute(async (trx) => {
      const row = await docs.read(trx, input.doc);
      const shown = row.uri.replace(/^doc:\/\//, "");
      this.checkKind(row);
      if (input.expected_version !== undefined && input.expected_version !== row.version) throw this.conflict(shown, row.version, input.expected_version);
      const before = this.stored(row, shown, "Nothing was applied. Repair it with update_doc (content: the whole diagram document as JSON), then send the ops again.");
      const applied = applyOps(before, await normalizeOpLinks(input.ops, this.links, trx));
      if (!applied.ok) throw applied.error;
      if (JSON.stringify(applied.document) === row.content) return this.dto(row, false, null, applied.document);
      const document = await placeNew(applied.document);
      const content = JSON.stringify(document);

      const at = this.clock.now();
      const written = await docs.writeContent(trx, { id: row.id, version: row.version, content, updated_by: this.scope.actor.id, updated_at: at });
      if (!written) throw this.conflict(shown, row.version);
      const summary = describeOps(before, applied.document, applied.ops) || "changed its content";
      await this.activity.log(trx, {
        subject: row.stable_uri,
        action: "diagram_edited",
        summary: `${this.scope.who} edited diagram ${shown}: ${summary}`,
        changes: counts(before, document, row.content?.length ?? 0, content.length),
      });
      return this.dto({ ...row, version: row.version + 1, updated_at: at, content }, true, summary, document);
    });
  }

  /** Docs' content port, or VALIDATION saying how to wire it. */
  private port(): DiagramDocsPort {
    if (this.docs) return this.docs;
    throw invalid("Diagrams aren't wired on this server: Diagram was loaded without Docs' content port.", "Load Diagram with withNeeds(diagramModule, { docs: new DocsContentPort() }), as scaffold-server's modules.ts does.");
  }

  private checkKind(row: DiagramDocRow) {
    if (row.kind !== "diagram") {
      throw invalid(`${row.uri} is a ${row.kind} doc, not a diagram.`, 'Pass a diagram doc: list_docs shows each doc\'s kind, and create_diagram makes one.');
    }
  }

  /** The stored diagram, or VALIDATION saying how to repair it when it can't be read (PR #62 review). */
  private stored(row: DiagramDocRow, shown: string, hint: string): DiagramDocument {
    try {
      return parseDiagram(row.content ?? "");
    } catch (e) {
      if (!(e instanceof ScaffoldError)) throw e;
      throw new ScaffoldError(e.code, `The stored diagram ${shown} can't be read: ${e.message}`, hint);
    }
  }

  private conflict(shown: string, read: number, expected?: number) {
    return new ScaffoldError(
      "CONFLICT",
      expected === undefined ? `Diagram ${shown} was changed by someone else while these ops ran (it was at version ${read}).` : `Diagram ${shown} has changed (version ${read}, you expected ${expected}).`,
      `Nothing was applied. Re-read it with get_diagram, check your ops still make sense against the current diagram, then send them again with expected_version ${expected === undefined ? "set to its new version" : read}.`,
    );
  }

  private dto(row: DiagramDocRow, changed: boolean, summary: string | null, document: DiagramDocument): DiagramEditDTO {
    return { uri: row.uri, stable_uri: row.stable_uri, title: row.title, version: row.version, updated_at: row.updated_at, changed, summary, document };
  }
}

/** The activity entry's `changes`: counts that moved, and the content's length (Docs logs no content, D10). */
function counts(before: DiagramDocument, after: DiagramDocument, wasLength: number, length: number): Record<string, [unknown, unknown]> {
  const changes: Record<string, [unknown, unknown]> = {};
  for (const part of ["nodes", "edges", "groups"] as const) {
    if (before[part].length !== after[part].length) changes[part] = [before[part].length, after[part].length];
  }
  changes.content_length = [wasLength, length];
  return changes;
}

/** A flowchart's groups, nodes and edges as `newContent` takes them; its direction isn't stored (D56). */
function fromMermaid(text: string): DiagramContentInput {
  const { groups, nodes, edges } = importMermaid(text);
  return { groups, nodes, edges };
}

/** true when the edge starts or ends at the node. */
function touches(edge: DiagramEdge, node: string): boolean {
  return edge.from === node || edge.to === node;
}

/**
 * The doc reference and node to read: a link may end in `#node=<id>` (how tasks and comments point
 * at one node), the same as passing `node`. Any other fragment is refused, as is a different `node`.
 */
function splitNodeRef(doc: string, node: string | undefined): { ref: string; node: string | undefined } {
  const hash = doc.indexOf("#");
  if (hash < 0) return { ref: doc, node };
  const fragment = doc.slice(hash + 1);
  const m = /^node=(.+)$/.exec(fragment);
  if (!m) {
    throw invalid(`"${doc}" points at "#${fragment}" in a diagram; get_diagram reads the whole diagram or one node.`, "Drop the #... part, or use #node=<id> (or `node`) to read one node.");
  }
  if (node !== undefined && node !== m[1]) {
    throw invalid(`"${doc}" names node "${m[1]}", but \`node\` is "${node}".`, "Name the node once: in the link's #node= or in `node`.");
  }
  return { ref: doc.slice(0, hash), node: m[1] };
}
