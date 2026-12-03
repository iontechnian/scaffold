import { asPlatformDb, invalid, notFound, ScaffoldError, type ActivityLogger, type ActorScope, type Clock, type IdGenerator, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isClosed } from "../status/is-closed.js";
import { refOf, type TaskRow } from "../task/task-row.js";
import type { TaskRepository } from "../task/task.repository.js";
import type { AssetPort } from "./asset.port.js";
import type { EvidenceDTO } from "./evidence.dto.js";
import { assetLinkOf, assetLinksOf, describeSections, linkUrlsOf, storedBody } from "./evidence-sections.js";
import type { EvidenceSectionInput } from "./evidence-section-kind.js";
import type { EvidenceRepository } from "./evidence.repository.js";
import type { AddEvidenceInput, ListEvidenceInput, UpdateEvidenceInput, WithdrawEvidenceInput } from "./evidence.shapes.js";
import type { EvidenceTable } from "./evidence.table.js";
import type { EvidenceViews } from "./evidence-views.js";

const clip = (t: string) => (t.length > 80 ? `${t.slice(0, 77)}...` : t);

/**
 * Evidence: structured proof of work on a task (docs/suite/evidence.md). Records are added with
 * their sections in one call, edited by their author while the task is open, superseded by a newer
 * record, or withdrawn with a reason. Asset refs are checked through the `AssetPort` (Docs), link
 * sections through the link registry; each change writes one activity entry on the task.
 */
export class EvidenceService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly evidence: EvidenceRepository,
    private readonly views: EvidenceViews,
    private readonly links: LinkRegistry,
    private readonly assets: AssetPort | undefined,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Every record on a task in full (current, superseded and withdrawn), oldest first. */
  async listEvidence(input: ListEvidenceInput): Promise<EvidenceDTO[]> {
    const row = await this.tasks.resolveRow(this.db, input.task);
    const all = await this.evidence.forTask(this.db, row.id);
    return this.views.full(this.db, refOf(row), all);
  }

  async addEvidence(input: AddEvidenceInput): Promise<EvidenceDTO> {
    return this.db.transaction().execute(async (trx) => {
      const task = await this.tasks.resolveRow(trx, input.task);
      const ref = refOf(task);
      let replaced: EvidenceTable | undefined;
      if (input.supersedes) {
        replaced = await this.evidence.byId(trx, input.supersedes);
        if (replaced.task_id !== task.id) {
          throw invalid(`Evidence ${replaced.id} is on another task, not ${ref}.`, `supersedes must name a current record on ${ref}; get_task ${ref} lists them under \`evidence\`.`);
        }
        if (replaced.status !== "current") {
          throw new ScaffoldError("CONFLICT", `Evidence ${replaced.id} is already ${replaced.status}.`, `Only a current record can be superseded; get_task ${ref} lists them under \`evidence\`. Or add this record without supersedes.`);
        }
      }
      const sections = await this.prepareSections(trx, input.sections);
      const ts = this.clock.now();
      const id = this.ids.newId("evd");
      await trx
        .insertInto("evidence")
        .values({
          id,
          task_id: task.id,
          title: input.title.trim(),
          summary: input.summary?.trim() || null,
          status: "current",
          supersedes_id: replaced?.id ?? null,
          withdrawn_reason: null,
          withdrawn_by: null,
          withdrawn_at: null,
          created_by: this.scope.actor.id,
          created_at: ts,
          updated_at: ts,
          version: 1,
        })
        .execute();
      await this.evidence.replaceSections(trx, id, sections);
      if (replaced) {
        // Conditional, like update and withdraw: a concurrent withdraw or supersede of the same record wins.
        const superseded = await trx
          .updateTable("evidence")
          .set({ status: "superseded", updated_at: ts, version: replaced.version + 1 })
          .where("id", "=", replaced.id)
          .where("status", "=", "current")
          .where("version", "=", replaced.version)
          .executeTakeFirst();
        if (Number(superseded.numUpdatedRows) !== 1) throw this.conflict(replaced);
      }
      await this.touch(trx, task, ts);
      const what = describeSections(sections.map((s) => ({ kind: s.kind, ...s.body })));
      await this.activity.log(trx, {
        task_id: task.id,
        space_id: task.space_id,
        action: "evidence_added",
        summary: `${this.scope.who} added evidence "${clip(input.title.trim())}" to ${ref}: ${what}${replaced ? `, superseding "${clip(replaced.title)}"` : ""}`,
        changes: replaced ? { superseded: [replaced.id, id] } : undefined,
      });
      return (await this.views.full(trx, ref, [await this.evidence.byId(trx, id)]))[0]!;
    });
  }

  /** Title, summary or sections, by the record's author, while the task is open and the record current. */
  async updateEvidence(input: UpdateEvidenceInput): Promise<EvidenceDTO> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.evidence.byId(trx, input.evidence);
      const task = await this.tasks.resolveRow(trx, row.task_id);
      const ref = refOf(task);
      if (row.created_by !== this.scope.actor.id) {
        throw invalid(
          `Evidence ${row.id} was added by ${row.created_by}; only its author can edit it.`,
          `Add a new record with add_evidence and supersedes: "${row.id}" instead (it keeps this one as history).`,
        );
      }
      if (isClosed(task.status_category)) {
        throw new ScaffoldError("CONFLICT", `${ref} is ${task.status_name}, so its evidence can't be edited.`, `Move ${ref} back to an open status with update_task first, or add a new record with add_evidence.`);
      }
      if (row.status !== "current") {
        throw new ScaffoldError("CONFLICT", `Evidence ${row.id} is ${row.status} and can't be edited.`, `Edit a current record (get_task ${ref} lists them under \`evidence\`), or add a new one with add_evidence.`);
      }
      if (input.expected_version !== undefined && input.expected_version !== row.version) throw this.conflict(row, input.expected_version);

      const changes: Record<string, [unknown, unknown]> = {};
      const patch: Partial<EvidenceTable> = {};
      const title = input.title?.trim();
      if (title !== undefined && title !== row.title) [patch.title, changes.title] = [title, [row.title, title]];
      if (input.summary !== undefined) {
        const summary = input.summary?.trim() || null;
        if (summary !== row.summary) [patch.summary, changes.summary] = [summary, [row.summary, summary]];
      }
      let sections: Awaited<ReturnType<EvidenceService["prepareSections"]>> | undefined;
      if (input.sections) {
        const before = (await this.evidence.sections(trx, [row.id])).get(row.id)!;
        // Asset refs the record already holds aren't re-checked (one may have expired since), only new ones.
        const kept = new Set(assetLinksOf(before.map((b) => ({ kind: b.kind, ...JSON.parse(b.body) }))));
        sections = await this.prepareSections(trx, input.sections, kept);
        const same = before.length === sections.length && before.every((b, i) => b.kind === sections![i]!.kind && b.title === sections![i]!.title && b.body === JSON.stringify(sections![i]!.body));
        if (same) sections = undefined;
        else changes.sections = [describeSections(before.map((b) => ({ kind: b.kind, ...JSON.parse(b.body) }))), describeSections(sections.map((s) => ({ kind: s.kind, ...s.body })))];
      }
      if (!Object.keys(changes).length) return (await this.views.full(trx, ref, [row], await this.evidence.forTask(trx, task.id)))[0]!;

      const ts = this.clock.now();
      const updated = await trx
        .updateTable("evidence")
        .set({ ...patch, updated_at: ts, version: row.version + 1 })
        .where("id", "=", row.id)
        .where("version", "=", row.version)
        .executeTakeFirst();
      if (Number(updated.numUpdatedRows) !== 1) throw this.conflict(row);
      if (sections) await this.evidence.replaceSections(trx, row.id, sections);
      await this.touch(trx, task, ts);
      const parts = [changes.title && "title", changes.summary && "summary", changes.sections && `sections (now ${changes.sections[1] || "none"})`].filter(Boolean);
      await this.activity.log(trx, {
        task_id: task.id,
        space_id: task.space_id,
        action: "evidence_updated",
        summary: `${this.scope.who} updated evidence "${clip(title ?? row.title)}" on ${ref}: ${parts.join(", ")}`,
        changes,
      });
      return (await this.views.full(trx, ref, [await this.evidence.byId(trx, row.id)], await this.evidence.forTask(trx, task.id)))[0]!;
    });
  }

  /** Marks a current record withdrawn. Its author or any human may withdraw it. */
  async withdrawEvidence(input: WithdrawEvidenceInput): Promise<EvidenceDTO> {
    return this.db.transaction().execute(async (trx) => {
      const row = await this.evidence.byId(trx, input.evidence);
      const task = await this.tasks.resolveRow(trx, row.task_id);
      const ref = refOf(task);
      const { actor } = this.scope;
      if (row.created_by !== actor.id && actor.kind !== "human") {
        throw invalid(`Evidence ${row.id} was added by ${row.created_by}; only its author or a human can withdraw it.`, `Ask ${row.created_by} or a human (add_comment with kind "question" on ${ref}), or add a newer record with add_evidence and supersedes: "${row.id}".`);
      }
      if (row.status !== "current") {
        throw new ScaffoldError("CONFLICT", `Evidence ${row.id} is already ${row.status}.`, `Only current records can be withdrawn; get_task ${ref} lists them under \`evidence\`.`);
      }
      const reason = input.reason.trim();
      const ts = this.clock.now();
      const updated = await trx
        .updateTable("evidence")
        .set({ status: "withdrawn", withdrawn_reason: reason, withdrawn_by: actor.id, withdrawn_at: ts, updated_at: ts, version: row.version + 1 })
        .where("id", "=", row.id)
        .where("version", "=", row.version)
        .executeTakeFirst();
      if (Number(updated.numUpdatedRows) !== 1) throw this.conflict(row);
      await this.touch(trx, task, ts);
      await this.activity.log(trx, {
        task_id: task.id,
        space_id: task.space_id,
        action: "evidence_withdrawn",
        summary: `${this.scope.who} withdrew evidence "${clip(row.title)}" on ${ref}: ${clip(reason)}`,
        changes: { status: ["current", "withdrawn"] },
      });
      return (await this.views.full(trx, ref, [await this.evidence.byId(trx, row.id)]))[0]!;
    });
  }

  /**
   * Checks every asset and link the sections reference and returns them as stored: asset refs must
   * exist (pending is fine, failed isn't), images and before/after take images or videos only, and
   * link urls are stored in their stable form. Links in `kept` (already on the record being edited)
   * may since have gone missing or expired; only their media type is still checked, when known.
   */
  private async prepareSections(trx: Db, sections: readonly EvidenceSectionInput[], kept: ReadonlySet<string> = new Set()) {
    const assetLinks = assetLinksOf(sections);
    if (assetLinks.length) {
      if (!this.assets) {
        throw invalid("This server doesn't load Docs, so evidence can't reference assets.", "Use note, link or test_run sections (without output_asset), or run the server with the docs module.");
      }
      const found = await this.assets.describe(asPlatformDb(trx), assetLinks);
      const missing = assetLinks.filter((l) => !found.get(l) && !kept.has(l));
      if (missing.length) throw notFound(`Asset${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`, "Use the uri request_upload, upload_file or create_asset returned (asset://ast_...).");
      const failed = assetLinks.filter((l) => found.get(l)?.status === "failed" && !kept.has(l));
      if (failed.length) {
        throw invalid(`The upload of ${failed.join(", ")} expired unused, so the asset has no content.`, "Call request_upload again for that file, run its command, and use the new asset link.");
      }
      for (const s of sections) {
        const visual = s.kind === "before_after" ? [...s.before, ...s.after] : s.kind === "images" ? s.images : [];
        for (const r of visual) {
          const info = found.get(assetLinkOf(r.asset));
          if (info && !/^(image|video)\//.test(info.media_type)) {
            throw invalid(`${info.uri} is ${info.media_type}, but ${s.kind} sections show images and videos.`, "Put logs and other files in a test_run's output_asset or a link section, or reference an image or video here.");
          }
        }
      }
    }
    const urls = linkUrlsOf(sections);
    const stable = urls.length ? await this.links.normalize(urls, "stable", trx) : new Map<string, string>();
    return sections.map((s) => ({ kind: s.kind, title: s.title?.trim() || null, body: storedBody(s, stable) }));
  }

  private async touch(trx: Db, task: TaskRow, ts: string) {
    await trx.updateTable("tasks").set({ updated_at: ts }).where("id", "=", task.id).execute();
  }

  private conflict(row: EvidenceTable, expected?: number) {
    return new ScaffoldError(
      "CONFLICT",
      expected === undefined ? `Evidence ${row.id} changed while this edit was being made.` : `Evidence ${row.id} has changed (version ${row.version}, you expected ${expected}).`,
      "Re-read it with get_task, then retry your update.",
    );
  }
}
