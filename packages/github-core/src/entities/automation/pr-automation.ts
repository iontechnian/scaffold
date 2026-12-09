import { ScaffoldError, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { PullRequestRepository } from "../pull-request/pull-request.repository.js";
import { automationState, type AutomationState } from "./automation-state.js";
import { decide, type LinkEvent } from "./automation-rules.js";
import type { AutomationRunDTO } from "./automation-run.dto.js";
import type { AutomationTaskerServices } from "./automation-services.port.js";
import { PR_MERGED_MOVES_TO_DONE, PR_OPENED_MOVES_TO_REVIEW } from "./automation-settings.js";
import { closedUnmergedText, evidenceNeededText, movedToDoneText, movedToReviewText } from "./automation-text.js";
import type { AutomationRepository, PendingLink } from "./automation.repository.js";

interface TaskTarget {
  ref: string;
  spaceKey: string;
  archived: boolean;
}

/**
 * The PR automation (docs/suite/github.md §7, decisions.md D67), level-triggered: each run takes the
 * links whose current value (`linkValue`) differs from `acted_state`, decides per task against its
 * current status and all its live linked PRs (`decide`), acts through Tasker's services, then sets
 * `acted_state`. A crash before that leaves the links pending for the next run. Overlapping runs
 * can't act twice: a move passes `expected_version`, which Tasker checks in its UPDATE, so the second
 * gets CONFLICT and leaves the links to the next run, and a comment without a move is posted only by
 * the run whose conditional mark of the link wrote (`claimThenPost`). Links are marked handled
 * with the settings off too, so turning one on acts only on what happens afterwards; a task in an
 * archived space (or one that no longer exists) is never moved, its links only marked.
 *
 * `run` takes Tasker's services as an argument (`svc.services.prAutomation.run(svc.services)`),
 * because a scope's services can't switch persona: `runPrAutomation(handle)` passes those of a
 * handle acting as `github`, so the moves are GitHub's, under the evidence gate (D46). Marking a link
 * handled is the automation's own bookkeeping and writes no activity; the moves and comments it
 * makes are logged by Tasker as any other.
 */
export class PrAutomationService {
  constructor(
    private readonly db: Db,
    private readonly rows: AutomationRepository,
    private readonly prRows: PullRequestRepository,
    private readonly links: LinkRegistry,
  ) {}

  async run(tasker: AutomationTaskerServices): Promise<AutomationRunDTO> {
    const out: AutomationRunDTO = { handled: 0, moved: [], comments: 0, refused: [], pending: [] };
    const pending = await this.rows.pending(this.db);
    if (!pending.length) return out;
    const byTask = new Map<string, PendingLink[]>();
    for (const l of pending) byTask.set(l.task_id, [...(byTask.get(l.task_id) ?? []), l]);
    const targets = await this.targets([...byTask.keys()]);
    const live = new Map<string, AutomationState[]>();
    for (const l of await this.prRows.liveForTasks(this.db, [...byTask.keys()])) live.set(l.task_id, [...(live.get(l.task_id) ?? []), automationState(l.pr)]);
    const settings = new Map<string, Promise<{ toReview: boolean; toDone: boolean }>>();
    const settingsOf = (key: string) => {
      if (!settings.has(key)) settings.set(key, readSettings(tasker, key));
      return settings.get(key)!;
    };

    for (const [taskId, links] of byTask) {
      const target = targets.get(taskId);
      try {
        if (target && !target.archived) {
          // A settings read that fails says nothing about the task: retried by the next run.
          const s = await settingsOf(target.spaceKey).catch((err: unknown) => {
            throw new SettingsUnreadable(err);
          });
          if (s.toReview || s.toDone) await this.act(tasker, taskId, target, s, links, live.get(taskId) ?? [], out);
        }
      } catch (err) {
        // A concurrent change of the task, or a failure that isn't the call's fault, is retried by
        // the next run; a refusal (the task can't move there) would be refused again, so it is handled.
        const reason = err instanceof Error ? err.message : String(err);
        if (!(err instanceof ScaffoldError) || err.code === "CONFLICT") {
          out.pending.push({ task: target?.ref ?? taskId, reason });
          continue;
        }
        out.refused.push({ task: target?.ref ?? taskId, reason });
      }
      // Counted only where this run wrote: an overlapping run may have marked some first.
      for (const l of links) if (await this.rows.markHandled(this.db, l)) out.handled++;
    }
    return out;
  }

  /** Decides for one task and acts: a move (with its comment) and comments on PRs closed without merging. */
  private async act(tasker: AutomationTaskerServices, taskId: string, target: TaskTarget, settings: { toReview: boolean; toDone: boolean }, links: PendingLink[], live: AutomationState[], out: AutomationRunDTO) {
    const task = await tasker.tasks.getCompact(taskId);
    const events: LinkEvent[] = links.map((l) => ({ number: l.number, value: l.value }));
    const decision = decide({ category: task.status_category, settings, events, live });
    // The move first: a concurrent change (CONFLICT) then leaves the links pending before anything was written.
    // A refusal (e.g. no review status in the space) still lets the closed-unmerged comments through,
    // then reaches `run`, which reports it and marks the links.
    let refusal: ScaffoldError | null = null;
    if (decision.move && decision.because) {
      const because = decision.because;
      try {
        await this.move(tasker, taskId, target, task, decision.move, because, links.find((l) => l.number === because.number && l.value === because.value)!, out);
      } catch (err) {
        if (!(err instanceof ScaffoldError) || err.code === "CONFLICT") throw err;
        refusal = err;
      }
    }
    for (const n of decision.closedUnmerged) {
      const link = links.find((x) => x.number === n && x.value === "closed");
      if (link && (await this.claimThenPost(link, () => tasker.comments.addComment({ task: taskId, body: closedUnmergedText(n), kind: "comment" })))) out.comments++;
    }
    if (refusal) throw refusal;
  }

  private async move(tasker: AutomationTaskerServices, taskId: string, target: TaskTarget, task: { ref: string; version: number }, to: "review" | "done", because: LinkEvent, link: PendingLink, out: AutomationRunDTO) {
    const comment = to === "done" ? movedToDoneText(because) : movedToReviewText(because);
    try {
      await tasker.taskWrites.updateTask({ task: taskId, status: to, expected_version: task.version, comment, comment_kind: "comment", detail: "compact" });
      out.moved.push({ task: task.ref, to });
    } catch (err) {
      // The evidence gate (D46) holds for GitHub as for any agent: say what's missing instead, and
      // don't retry; whoever adds the evidence moves the task. Never override_evidence.
      if (!(err instanceof ScaffoldError) || err.code !== "BLOCKED" || (err.details as { gate?: string } | undefined)?.gate !== "evidence_required_for_review") throw err;
      if (await this.claimThenPost(link, () => tasker.comments.addComment({ task: taskId, body: evidenceNeededText(because, target.spaceKey, task.ref), kind: "comment" }))) out.comments++;
    }
  }

  /**
   * A comment without a move has no version check, so the link is won first: only the run whose
   * conditional mark wrote posts it, and a failed post puts the old `acted_state` back so the next run
   * tries again. A crash between the mark and the post loses that one comment, never a move
   * (decisions.md D67 (7)). Returns whether this run posted it.
   */
  private async claimThenPost(link: PendingLink, post: () => Promise<unknown>): Promise<boolean> {
    if (!(await this.rows.markHandled(this.db, link))) return false;
    try {
      await post();
    } catch (err) {
      await this.rows.restore(this.db, link);
      throw err;
    }
    link.acted = link.value;
    return true;
  }

  /** The tasks' refs and spaces through `task://` and `space://`, with whether the space is archived; a task that no longer exists is left out. */
  private async targets(taskIds: readonly string[]): Promise<Map<string, TaskTarget>> {
    const uris = taskIds.map((id) => `task://${id}`);
    const tasks = await this.links.describe(uris, this.db);
    const refs = new Map<string, string>();
    for (const id of taskIds) {
      const readable = tasks.get(`task://${id}`)?.readable;
      if (readable) refs.set(id, readable.slice("task://".length));
    }
    const keyOf = (ref: string) => ref.slice(0, ref.lastIndexOf("-"));
    const spaceUris = [...new Set([...refs.values()].map((r) => `space://${keyOf(r)}`))];
    const spaces = spaceUris.length ? await this.links.describe(spaceUris, this.db) : new Map();
    const out = new Map<string, TaskTarget>();
    for (const [id, ref] of refs) {
      const space = spaces.get(`space://${keyOf(ref)}`);
      if (space) out.set(id, { ref, spaceKey: keyOf(ref), archived: space.archived === true });
    }
    return out;
  }
}

async function readSettings(tasker: AutomationTaskerServices, space: string) {
  const { settings } = await tasker.processSettings.getProcessSettings({ space });
  const on = (name: string) => settings.find((s) => s.name === name)?.value === true;
  return { toReview: on(PR_OPENED_MOVES_TO_REVIEW), toDone: on(PR_MERGED_MOVES_TO_DONE) };
}

/** A settings read that failed: not a `ScaffoldError`, so `run` leaves the task's links pending rather than counting it a refusal. */
class SettingsUnreadable extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}
