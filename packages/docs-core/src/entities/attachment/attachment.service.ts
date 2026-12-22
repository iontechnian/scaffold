import { type ActivityLogger, type ActorScope, type Clock, conflictOnDuplicate, type IdGenerator, invalid, type LinkRegistry, notFound, ScaffoldError, splitLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { AssetRepository } from "../asset/asset.repository.js";
import type { DocRepository } from "../doc/doc.repository.js";
import { SUBJECT_FORMS, SUBJECT_KINDS, type SubjectKind } from "./attachment-subject.js";
import { stableTarget, storedTarget, targetIdOf } from "./attachment-target.js";
import { attachmentViews } from "./attachment-view.js";
import type { AttachmentDTO, AttachmentView } from "./attachment.dto.js";
import type { AttachmentRepository } from "./attachment.repository.js";
import { type AttachInput, type DetachInput, type ListAttachmentsInput, MAX_ATTACHMENTS_PER_SUBJECT, type ReorderAttachmentsInput } from "./attachment.shapes.js";
import type { AttachmentsTable } from "./attachment.table.js";
import type { SubjectActivityPort } from "./subject-activity.port.js";

/** A subject in both forms: stored (`task://tsk_...`) and shown (`task://TASKER-12`), and its kind. */
interface Subject {
  stable: string;
  readable: string;
  kind: SubjectKind;
}

/**
 * Attachments (docs/suite/docs.md §7): docs and assets linked to a subject, a task or a list
 * (decisions.md D61; `attachment-subject.ts` lists the kinds). Both
 * ends are stored as stable links (decisions.md D35); the subject is resolved through the platform's
 * link registry, so Docs never imports Tasker, and the target through Docs' own repositories.
 *
 * Every attach and detach logs one entry whose `subject` is the target (so the doc's or asset's
 * history shows where it was attached) and which the subject's module places in the subject's
 * history through the `SubjectActivityPort` (Tasker: the task's `task_id` and `space_id`, so
 * get_task's recent activity shows it; a list's `space_id`), decisions.md D38, D61.
 */
export class AttachmentService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly attachments: AttachmentRepository,
    private readonly docs: DocRepository,
    private readonly assets: AssetRepository,
    private readonly links: LinkRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly subjectActivity: SubjectActivityPort | undefined,
  ) {}

  /** A subject's attachments in their order. */
  async listAttachments(input: ListAttachmentsInput): Promise<AttachmentDTO[]> {
    const subject = await this.subject(this.db, input.subject);
    return this.toDtos(this.db, subject, await this.attachments.forSubject(this.db, subject.stable));
  }

  /** Attaches a doc or asset to a subject, after its existing attachments. CONFLICT if it is already attached. */
  async attach(input: AttachInput): Promise<AttachmentDTO> {
    return this.db.transaction().execute(async (trx) => {
      const subject = await this.subject(trx, input.subject);
      const target = await stableTarget(trx, input.target, this.docs, this.assets);
      const attached = () =>
        new ScaffoldError(
          "CONFLICT",
          `"${input.target.trim()}" is already attached to ${refOf(subject)}.`,
          `Nothing to do: ${subject.kind.listedBy}. To change its note, detach it and attach it again.`,
        );
      if (await this.attachments.find(trx, subject.stable, target)) throw attached();
      if (((await this.attachments.counts(trx, [subject.stable])).get(subject.stable) ?? 0) >= MAX_ATTACHMENTS_PER_SUBJECT) {
        throw invalid(
          `${refOf(subject)} already has ${MAX_ATTACHMENTS_PER_SUBJECT} attachments, the most a ${subject.kind.noun} can have.`,
          "Detach ones it no longer needs, or collect related pages under one parent page and attach that instead.",
        );
      }
      const row: AttachmentsTable = {
        id: this.ids.newId("att"),
        subject: subject.stable,
        target,
        note: input.note?.trim() || null,
        position: await this.attachments.nextPosition(trx, subject.stable),
        created_by: this.scope.actor.id,
        created_at: this.clock.now(),
      };
      // A concurrent attach of the same target can pass the check above too; its insert then hits
      // the unique index (PLAT-13). Two concurrent attaches may share a position; the list breaks
      // that tie by id.
      await conflictOnDuplicate(trx.insertInto("attachments").values(row).execute(), attached, "attachments_subject_target_idx");
      const [dto] = await this.toDtos(trx, subject, [row]);
      await this.log(trx, subject, target, "attached", `${this.scope.who} attached ${shown(dto!)} to ${refOf(subject)}`);
      return dto!;
    });
  }

  /** Removes an attachment. The doc or asset itself stays: it may be used elsewhere. */
  async detach(input: DetachInput): Promise<{ detached: AttachmentDTO }> {
    return this.db.transaction().execute(async (trx) => {
      const subject = await this.subject(trx, input.subject);
      const given = input.target.trim();
      const target = await stableTarget(trx, given, this.docs, this.assets).catch((e: unknown) => {
        if (e instanceof ScaffoldError && e.code === "NOT_FOUND") return null;
        throw e;
      });
      const row = target !== null ? await this.attachments.find(trx, subject.stable, target) : await this.dangling(trx, subject, given);
      if (!row) throw notFound(`Attachment of "${given}" to ${refOf(subject)}`, `${subject.kind.listedBy}; pass one of their \`uri\`s as \`target\`.`);
      const [dto] = await this.toDtos(trx, subject, [row]);
      await trx.deleteFrom("attachments").where("id", "=", row.id).execute();
      await this.log(trx, subject, row.target, "detached", `${this.scope.who} detached ${shown(dto!)} from ${refOf(subject)}`);
      return { detached: dto! };
    });
  }

  /** Puts a subject's attachments in the given order; `order` lists every one of them by id, once. */
  async reorderAttachments(input: ReorderAttachmentsInput): Promise<AttachmentDTO[]> {
    return this.db.transaction().execute(async (trx) => {
      const subject = await this.subject(trx, input.subject);
      const rows = await this.attachments.forSubject(trx, subject.stable);
      const current = rows.map((r) => r.id);
      const order = input.order.map((id) => id.trim());
      if (order.length !== current.length || new Set(order).size !== order.length || !order.every((id) => current.includes(id))) {
        throw invalid(
          `\`order\` must list each of ${refOf(subject)}'s ${current.length} attachment${current.length === 1 ? "" : "s"} once.`,
          current.length ? `Its attachments are ${current.join(", ")}; pass all of them in the new order.` : "It has no attachments to reorder.",
        );
      }
      if (order.every((id, i) => id === current[i])) return this.toDtos(trx, subject, rows);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const reordered = order.map((id, i) => ({ ...byId.get(id)!, position: (i + 1) * 1024 }));
      for (const r of reordered) await trx.updateTable("attachments").set({ position: r.position }).where("id", "=", r.id).execute();
      const before = await this.toDtos(trx, subject, rows);
      const after = await this.toDtos(trx, subject, reordered);
      await this.activity.log(trx, {
        ...(await this.subjectActivity?.columns(trx, subject.stable)),
        subject: subject.stable,
        action: "attachments_reordered",
        summary: `${this.scope.who} reordered the attachments of ${refOf(subject)}`,
        changes: { order: [before.map((a) => a.uri), after.map((a) => a.uri)] },
      });
      return after;
    });
  }

  /**
   * A subject reference in both forms, through the link registry: a task ref ("TASKER-12") or link
   * (`task://TASKER-12`, `task://tsk_...`), or a list link (`list://TASKER/Beta`, `list://lst_...`).
   * A bare ref is a task's; other schemes are VALIDATION (decisions.md D61).
   */
  private async subject(db: Db, ref: string): Promise<Subject> {
    const r = ref.trim();
    const uri = r.includes("://") ? r : `task://${r}`;
    const kind = SUBJECT_KINDS.get(splitLink(uri).scheme);
    if (!kind) throw invalid(`Attachments go on tasks and lists, and "${r}" is neither.`, `Pass ${SUBJECT_FORMS}.`);
    const found = (await this.links.describe([uri], db)).get(uri)!;
    if (!found.exists) throw notFound(`${kind.noun[0]!.toUpperCase()}${kind.noun.slice(1)} "${r}"`, kind.missing);
    return { stable: found.stable!, readable: found.readable!, kind };
  }

  /**
   * The attachment of a target that no longer resolves, matched by the id the reference names in
   * any form (`ast_...`, `asset://ast_...`, `doc_...`, `doc://doc_...`, `doc://KEY/doc_...`) or by
   * the stored link itself, so it can still be detached.
   */
  private async dangling(db: Db, subject: Subject, given: string): Promise<AttachmentsTable | undefined> {
    const id = targetIdOf(given);
    return (await this.attachments.forSubject(db, subject.stable)).find((r) => {
      const t = storedTarget(r.target);
      return r.target === given || (id !== null && t.type !== "unknown" && t.id === id);
    });
  }

  /** One entry about the target, placed in the subject's history by the subject's module. */
  private async log(trx: Db, subject: Subject, target: string, action: string, summary: string) {
    await this.activity.log(trx, { ...(await this.subjectActivity?.columns(trx, subject.stable)), subject: target, action, summary });
  }

  private async toDtos(db: Db, subject: Subject, rows: readonly AttachmentsTable[]): Promise<AttachmentDTO[]> {
    return (await attachmentViews(db, rows)).map((v) => ({ ...v, subject: subject.readable }));
  }
}

/** "TASKER-12" from `task://TASKER-12`, "list TASKER/Beta" from `list://TASKER/Beta`, for summaries and messages. */
const refOf = (subject: Subject) => subject.kind.name(subject.readable);

/** How an attachment's target reads in a summary: its link and title. */
const shown = (a: AttachmentView) => (a.title ? `${a.uri} ("${a.title}")` : a.uri);
