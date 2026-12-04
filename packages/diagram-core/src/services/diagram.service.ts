import { type ActivityLogger, type ActorScope, type Clock, type Db, invalid, ScaffoldError } from "@scaffold/platform-core";
import { parseDiagram } from "../model/diagram.parse.js";
import type { DiagramDocument } from "../model/diagram.types.js";
import { applyOps } from "../ops/apply-ops.js";
import { describeOps } from "../ops/describe-ops.js";
import type { ApplyDiagramOpsInput } from "../ops/op.shapes.js";
import type { DiagramDocRow, DiagramDocsPort } from "./diagram-docs.port.js";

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
  ) {}

  /**
   * Applies ops to a diagram in one transaction (decisions.md D16): reads it, checks
   * `expected_version` (CONFLICT when it has moved on), applies the ops all or nothing (`applyOps`,
   * which validates the result), stores the canonical document with the version bumped, and logs one
   * activity entry that says what changed by label. Ops that change nothing write and log nothing.
   *
   * Nodes the ops add have no position; placing them (`place-new`, DIAG-3) belongs between applying
   * and storing, here.
   */
  async applyOps(input: ApplyDiagramOpsInput): Promise<DiagramEditDTO> {
    const docs = this.docs;
    if (!docs) {
      throw invalid("Diagram editing isn't wired on this server: Diagram was loaded without Docs' content port.", "Load Diagram with withNeeds(diagramModule, { docs: new DocsContentPort() }), as scaffold-server's modules.ts does.");
    }
    return this.db.transaction().execute(async (trx) => {
      const row = await docs.read(trx, input.doc);
      const shown = row.uri.replace(/^doc:\/\//, "");
      if (row.kind !== "diagram") {
        throw invalid(`${row.uri} is a ${row.kind} doc, not a diagram.`, 'Pass a diagram doc: list_docs shows each doc\'s kind, and create_doc with kind "diagram" makes one.');
      }
      if (input.expected_version !== undefined && input.expected_version !== row.version) throw this.conflict(shown, row.version, input.expected_version);
      const before = parseDiagram(row.content ?? "");
      const applied = applyOps(before, input.ops);
      if (!applied.ok) throw applied.error;
      const content = JSON.stringify(applied.document);
      if (content === row.content) return this.dto(row, false, null, applied.document);

      const at = this.clock.now();
      const written = await docs.writeContent(trx, { id: row.id, version: row.version, content, updated_by: this.scope.actor.id, updated_at: at });
      if (!written) throw this.conflict(shown, row.version);
      const summary = describeOps(before, applied.document, applied.ops) || "changed its content";
      await this.activity.log(trx, {
        subject: row.stable_uri,
        action: "diagram_edited",
        summary: `${this.scope.who} edited diagram ${shown}: ${summary}`,
        changes: counts(before, applied.document, row.content?.length ?? 0, content.length),
      });
      return this.dto({ ...row, version: row.version + 1, updated_at: at, content }, true, summary, applied.document);
    });
  }

  private conflict(shown: string, read: number, expected?: number) {
    return new ScaffoldError(
      "CONFLICT",
      expected === undefined ? `Diagram ${shown} was changed by someone else while these ops ran (it was at version ${read}).` : `Diagram ${shown} has changed (version ${read}, you expected ${expected}).`,
      `Nothing was applied. Re-read it with get_doc, check your ops still make sense against the current diagram, then send them again with expected_version ${expected === undefined ? "set to its new version" : read}.`,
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
