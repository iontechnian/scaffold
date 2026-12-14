import type { AutomationState } from "./automation-state.js";
import type { LinkValue } from "./link-value.js";

/** A pending link of one task: its PR's number and the value it now has (github.md §7). */
export interface LinkEvent {
  number: number;
  value: LinkValue;
}

export interface TaskSituation {
  /** The task's status category now. */
  category: string;
  /** Which of GitHub's process settings apply in the task's space. */
  settings: { toReview: boolean; toDone: boolean };
  /** The task's links whose value differs from `acted_state`. */
  events: readonly LinkEvent[];
  /** The automation states of every live linked PR of the task, pending or not. */
  live: readonly AutomationState[];
}

export interface Decision {
  /** Where to move the task, if anywhere: its space's first status of that category. */
  move: "review" | "done" | null;
  /** The event the move answers, which its comment names. */
  because: LinkEvent | null;
  /** PRs closed without merging that get a comment of their own (not the one a move names). */
  closedUnmerged: number[];
}

const OPEN = new Set(["backlog", "todo", "in_progress"]);
const CLOSED = new Set(["done", "cancelled"]);
/** Which event a move to done names when several triggered it. */
const DONE_TRIGGER: readonly LinkValue[] = ["merged", "closed", "removed"];

/**
 * Pure: what the automation does for one task (github.md §7, decisions.md D67). Never backwards: to
 * review only from backlog, todo or in progress, to done from anything but done or cancelled.
 *
 * - `pr_merged_moves_to_done`: checked when a linked PR merged or closed, or a link was removed;
 *   moves when every live linked PR is merged or closed and at least one merged.
 * - `pr_opened_moves_to_review`: a linked PR that is now open and not a draft.
 *
 * Settings off, the decision is to do nothing, and the caller still marks the links handled, so
 * turning a setting on acts only on what happens afterwards.
 */
export function decide(t: TaskSituation): Decision {
  const closed = t.settings.toDone ? t.events.filter((e) => e.value === "closed").map((e) => e.number) : [];
  if (t.settings.toDone && !CLOSED.has(t.category)) {
    const trigger = DONE_TRIGGER.map((v) => t.events.find((e) => e.value === v)).find((e) => e !== undefined);
    const finished = t.live.length > 0 && t.live.every((s) => s === "merged" || s === "closed") && t.live.includes("merged");
    if (trigger && finished) return { move: "done", because: trigger, closedUnmerged: closed.filter((n) => !(trigger.value === "closed" && n === trigger.number)) };
  }
  if (t.settings.toReview && OPEN.has(t.category)) {
    const ready = t.events.find((e) => e.value === "ready");
    if (ready) return { move: "review", because: ready, closedUnmerged: closed };
  }
  return { move: null, because: null, closedUnmerged: closed };
}
