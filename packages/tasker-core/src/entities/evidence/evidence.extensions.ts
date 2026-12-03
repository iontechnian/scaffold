import { type ActivityLogger, type ActorScope, asPlatformDb, invalid, ScaffoldError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { ProcessSettingRepository } from "../playbook/process-setting.repository.js";
import type { StatusRepository } from "../status/status.repository.js";
import type { TaskCreateHook, TaskDetailEnricher, TaskSummaryEnricher, TaskUpdateHook } from "../task/task-extensions.js";
import type { TaskSummary } from "../task/task.dto.js";
import { refOf } from "../task/task-row.js";
import type { AssetPort } from "./asset.port.js";
import { assetLinksOf } from "./evidence-sections.js";
import type { EvidenceRepository } from "./evidence.repository.js";
import type { EvidenceViews } from "./evidence-views.js";

/** Task summaries get `evidence_count` (current records) when the task has any. */
export class EvidenceSummary implements TaskSummaryEnricher {
  constructor(private readonly evidence: EvidenceRepository) {}

  summaries: TaskSummaryEnricher["summaries"] = async (db, taskIds) => {
    const out = new Map<string, Partial<TaskSummary>>();
    for (const [id, n] of await this.evidence.currentCounts(db, taskIds)) out.set(id, { evidence_count: n });
    return out;
  };
}

/** get_task lists current records in full as `evidence`, superseded and withdrawn ones as one line each in `evidence_history`. */
export class EvidenceDetail implements TaskDetailEnricher {
  constructor(
    private readonly evidence: EvidenceRepository,
    private readonly views: EvidenceViews,
  ) {}

  detail: TaskDetailEnricher["detail"] = async (db, row) => {
    const all = await this.evidence.forTask(db, row.id);
    const current = all.filter((r) => r.status === "current");
    const earlier = all.filter((r) => r.status !== "current");
    return { evidence: await this.views.full(db, refOf(row), current, all), evidence_history: await this.views.lines(db, earlier, all) };
  };
}

/** What keeps a task from passing the review gate, or null when it passes. */
interface GateGap {
  reason: string;
  hint: string;
}

/**
 * The review gate (evidence.md §5, decisions.md D46): when a space's process has
 * `evidence_required_for_review`, moving a task into a `review`-category status needs at least one
 * `current` record whose assets are all `ready` (superseded and withdrawn records don't count, Q7).
 * A human can move it anyway with `override_evidence: true`, logged as `evidence_gate_overridden`;
 * agents can't. Moves between two review statuses, and every other change, pass untouched.
 * An agent can't create a task straight into a review status in a gated space either (a new task
 * has no evidence yet); a human can, as they could override.
 */
export class EvidenceReviewGate implements TaskUpdateHook, TaskCreateHook {
  constructor(
    private readonly scope: ActorScope,
    private readonly statuses: StatusRepository,
    private readonly settings: ProcessSettingRepository,
    private readonly evidence: EvidenceRepository,
    private readonly assets: AssetPort | undefined,
    private readonly activity: ActivityLogger,
  ) {}

  onCreate: TaskCreateHook["onCreate"] = async (db, { space, node }) => {
    if (node.status === undefined || this.scope.actor.kind === "human") return;
    const status = this.statuses.resolve(await this.statuses.forSpace(db, space.id), node.status, space.key);
    if (status.category !== "review") return;
    if (!(await this.settings.effective(db, "evidence_required_for_review", space.id)).value) return;
    throw new ScaffoldError(
      "BLOCKED",
      `"${node.title.trim()}" can't be created in ${status.name}: ${space.key} requires evidence before a task moves to review, and a new task has none.`,
      `Create it in another status (or leave status out), add proof with add_evidence, then move it with update_task (status "review").`,
      { gate: "evidence_required_for_review", reason: "a new task has no evidence" },
    );
  };

  onUpdate: TaskUpdateHook["onUpdate"] = async (db, { space, row, input }) => {
    if (input.status === undefined || row.status_category === "review") return {};
    const next = this.statuses.resolve(await this.statuses.forSpace(db, space.id), input.status, space.key);
    if (next.category !== "review") return {};
    if (!(await this.settings.effective(db, "evidence_required_for_review", space.id)).value) return {};
    const ref = refOf(row);
    const gap = await this.gap(db, row.id, ref);
    if (!gap) return {};
    const rule = `${space.key} requires evidence before a task moves to review`;
    if (input.override_evidence) {
      if (this.scope.actor.kind !== "human") {
        throw invalid(`Only humans can override the evidence gate; ${this.scope.actor.id} is an agent.`, `${gap.hint} If the evidence can't be provided, ask a human (add_comment with kind "question" on ${ref}).`);
      }
      await this.activity.log(db, {
        task_id: row.id,
        space_id: space.id,
        action: "evidence_gate_overridden",
        summary: `${this.scope.who} moved ${ref} to ${next.name} without the evidence ${space.key} requires (${gap.reason})`,
      });
      return {};
    }
    throw new ScaffoldError("BLOCKED", `${ref} can't move to ${next.name}: ${rule}, and ${gap.reason}.`, `${gap.hint} A human can move it anyway with override_evidence: true.`, {
      gate: "evidence_required_for_review",
      reason: gap.reason,
    });
  };

  private async gap(db: Db, taskId: string, ref: string): Promise<GateGap | null> {
    const current = (await this.evidence.forTask(db, taskId)).filter((r) => r.status === "current");
    if (!current.length) {
      return {
        reason: "it has no current evidence",
        hint: `Add proof of the work with add_evidence (task: "${ref}"): before/after screenshots, a test run, a note or a link; superseded and withdrawn records don't count. Then move it again.`,
      };
    }
    const sections = await this.evidence.sections(db, current.map((r) => r.id));
    const linksOf = (id: string) => assetLinksOf(sections.get(id)!.map((s) => ({ kind: s.kind, ...(JSON.parse(s.body) as Record<string, unknown>) })));
    const all = [...new Set(current.flatMap((r) => linksOf(r.id)))];
    // Without an AssetPort no record can reference assets (add_evidence refuses them), so there is nothing to wait for.
    if (!this.assets || !all.length) return null;
    const info = await this.assets.describe(asPlatformDb(db), all);
    const waiting: string[] = [];
    for (const r of current) {
      const notReady = linksOf(r.id).map((l) => info.get(l)?.status ?? "missing").filter((s) => s !== "ready");
      if (!notReady.length) return null;
      const counts = new Map<string, number>();
      for (const s of notReady) counts.set(s, (counts.get(s) ?? 0) + 1);
      waiting.push(`${r.id}: ${[...counts].map(([s, n]) => `${n} ${s}`).join(", ")}`);
    }
    return {
      reason: `its evidence is still waiting on uploads (${waiting.join("; ")})`,
      hint: `Finish the uploads: run the curl commands request_upload returned (or use upload_file). A failed upload expired unused: request a new one and replace the asset with update_evidence. Then move it again.`,
    };
  }
}
