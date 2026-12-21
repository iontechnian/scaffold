import type { BuildReply } from "../prompts/build-prompt.js";
import type { ChecklistItemView } from "../scaffold/task-view.js";
import { rethrowTransient } from "../scaffold/transient.js";
import type { RunContext } from "./run-context.js";

/**
 * The task's checklist across a run (RUN-25). The build and follow-up agents tick items with
 * `edit_checklist` as they finish them and report what is done and what is left; the reports are
 * kept in the run's notes. At hand-off the runner ticks the items reported done that are still open
 * (an agent that forgot), and the result comment names each item left open, with the agent's reason.
 */

/**
 * Keeps a build or follow-up agent's checklist report. Finished items add up across replies, except
 * that an item a later reply names as left is no longer counted done (it reverted that work or
 * unticked it), and the latest list of open items wins. References are resolved against the task's
 * checklist, so an item given by text in one reply and by id in another still matches; one that
 * names no item (or when the checklist can't be read) is compared as given.
 */
export async function noteChecklist(ctx: RunContext, reply: BuildReply): Promise<void> {
  if (!reply.checklistDone?.length && !reply.checklistLeft) return;
  let items: ChecklistItemView[] = [];
  try {
    items = (await ctx.deps.api.getTask(ctx.ref)).checklist ?? [];
  } catch (e) {
    rethrowTransient(e);
    ctx.deps.log.error(`${ctx.label}: reading the checklist failed: ${(e as Error).message}`);
  }
  const key = (ref: string) => findItem(items, ref)?.id ?? ref.trim();
  const left = new Set((reply.checklistLeft ?? []).map((l) => key(l.item)));
  const done = [...new Set([...(ctx.notes.checklistDone ?? []), ...(reply.checklistDone ?? [])].map(key))].filter((k) => !left.has(k));
  ctx.note({ checklistDone: done, ...(reply.checklistLeft ? { checklistLeft: reply.checklistLeft } : {}) });
}

/** The item an agent's reference names: its id, its exact text (case aside) or its 1-based index. */
export function findItem(items: ChecklistItemView[], ref: string): ChecklistItemView | undefined {
  const r = ref.trim();
  return (
    items.find((i) => i.id === r) ??
    items.find((i) => i.text === r) ??
    items.find((i) => i.text.toLowerCase() === r.toLowerCase()) ??
    (/^\d+$/.test(r) ? items.find((i) => i.index === Number(r)) : undefined)
  );
}

/**
 * Ticks what the agents reported done and left unticked, then answers the result comment's
 * checklist line (none when the task has no checklist). A refused tick is logged and the item
 * stays open, named as such; it never stops the hand-off.
 */
export async function settleChecklist(ctx: RunContext): Promise<string[]> {
  const { api, log } = ctx.deps;
  let items = (await api.getTask(ctx.ref)).checklist ?? [];
  if (!items.length) return [];
  const notes = ctx.notes;
  const toTick = [...new Set((notes.checklistDone ?? []).map((r) => findItem(items, r)).filter((i): i is ChecklistItemView => !!i && !i.checked).map((i) => i.id))];
  if (toTick.length) {
    try {
      await api.editChecklist(ctx.ref, { check: toTick });
      items = (await api.getTask(ctx.ref)).checklist ?? items;
    } catch (e) {
      rethrowTransient(e);
      log.error(`${ctx.label}: ticking the checklist failed: ${(e as Error).message}`);
    }
  }
  const open = items.filter((i) => !i.checked);
  const done = items.length - open.length;
  if (!open.length) return [`- Checklist: all ${items.length} items done`];
  const reasons = new Map<string, string>();
  for (const l of notes.checklistLeft ?? []) {
    const item = findItem(items, l.item);
    if (item && l.reason) reasons.set(item.id, l.reason);
  }
  return [`- Checklist: ${done} of ${items.length} done; left open:`, ...open.map((i) => `  - ${i.text}: ${reasons.get(i.id) ?? "the build agent gave no reason"}`)];
}
