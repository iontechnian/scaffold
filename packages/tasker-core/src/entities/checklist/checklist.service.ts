import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid } from "../../shared/errors.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { refOf } from "../task/task-row.js";
import type { TaskRepository } from "../task/task.repository.js";
import { clip, progressOf, resolveChecklistItem } from "./checklist-items.js";
import type { ChecklistItemDTO } from "./checklist.dto.js";
import type { ChecklistRepository } from "./checklist.repository.js";
import type { EditChecklistInput } from "./checklist.shapes.js";
import type { ChecklistItemsTable } from "./checklist.table.js";

export class ChecklistService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly checklists: ChecklistRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
  ) {}

  /**
   * Add, tick, untick, rename, move and remove checklist items in one transaction with one
   * activity entry. Item refs (index, text or id) resolve against the checklist as it was
   * before this call, so indexes from get_task stay valid even when the call adds or removes items.
   */
  async editChecklist(input: EditChecklistInput): Promise<{ task: string; done: number; total: number; checklist: ChecklistItemDTO[] }> {
    const ops = [input.add, input.check, input.uncheck, input.remove, input.rename, input.move];
    if (!ops.some((o) => o?.length)) {
      throw invalid("Nothing to change.", "Pass at least one of add, check, uncheck, remove, rename or move.");
    }
    const added = (input.add ?? []).map((t) => t.trim());
    if (added.some((t) => !t)) throw invalid("Checklist item text cannot be empty.", "Pass non-empty strings in add.");

    const result = await this.db.transaction().execute(async (trx) => {
      const row = await this.tasks.resolveRow(trx, input.task);
      const ref = refOf(row);
      const items = await this.checklists.rows(trx, row.id);
      const before = progressOf(items);
      const resolve = (r: string | number) => resolveChecklistItem(items, r, ref);

      const ts = this.clock.now();
      const ticked = new Map<string, string>();
      const unticked = new Map<string, string>();
      const renamed: string[] = [];
      const moved: string[] = [];
      const removed = new Map<string, string>();
      const patches = new Map<string, Partial<ChecklistItemsTable>>();
      const patch = (id: string, p: Partial<ChecklistItemsTable>) => patches.set(id, { ...patches.get(id), ...p, updated_at: ts });

      for (const r of input.check ?? []) {
        const it = resolve(r);
        if (it.checked === 1 || ticked.has(it.id)) continue;
        patch(it.id, { checked: 1, checked_by: this.scope.actor.id, checked_at: ts });
        ticked.set(it.id, it.text);
      }
      for (const r of input.uncheck ?? []) {
        const it = resolve(r);
        if (ticked.has(it.id)) {
          // Ticked and unticked in the same call: they cancel out.
          ticked.delete(it.id);
          const { checked: _c, checked_by: _b, checked_at: _a, ...rest } = patches.get(it.id)!;
          patches.set(it.id, rest);
          continue;
        }
        if (it.checked === 0 || unticked.has(it.id)) continue;
        patch(it.id, { checked: 0, checked_by: null, checked_at: null });
        unticked.set(it.id, it.text);
      }
      for (const { item, text } of input.rename ?? []) {
        const it = resolve(item);
        const next = text.trim();
        if (!next) throw invalid("Checklist item text cannot be empty.", "To delete an item, use remove instead.");
        if (next === (patches.get(it.id)?.text ?? it.text)) continue;
        patch(it.id, { text: next });
        renamed.push(`"${clip(it.text)}" → "${clip(next)}"`);
      }
      for (const r of input.remove ?? []) {
        const it = resolve(r);
        removed.set(it.id, it.text);
      }

      // Reorder in memory, then rewrite the positions that changed.
      const order = items.filter((it) => !removed.has(it.id));
      for (const { item, position } of input.move ?? []) {
        const it = resolve(item);
        if (removed.has(it.id)) continue;
        const from = order.findIndex((o) => o.id === it.id);
        const to = Math.min(position, order.length) - 1;
        if (from === to) continue;
        order.splice(from, 1);
        order.splice(to, 0, it);
        moved.push(`"${clip(it.text)}" to ${to + 1}`);
      }
      if (moved.length) order.forEach((it, i) => it.position !== i && patch(it.id, { position: i }));

      for (const id of removed.keys()) {
        patches.delete(id);
        ticked.delete(id);
        unticked.delete(id);
      }
      if (removed.size) await trx.deleteFrom("checklist_items").where("id", "in", [...removed.keys()]).execute();
      for (const [id, p] of patches) {
        if (Object.keys(p).length > 1) await trx.updateTable("checklist_items").set(p).where("id", "=", id).execute();
      }
      const maxPos = order.reduce((m, it) => Math.max(m, patches.get(it.id)?.position ?? it.position), -1);
      await this.checklists.insert(trx, row.id, added, maxPos + 1, ts, this.scope.actor.id);

      const quote = (texts: Iterable<string>) => [...texts].map((t) => `"${clip(t)}"`).join(", ");
      const parts: string[] = [];
      if (added.length) parts.push(added.length > 3 ? `added ${added.length} items` : `added ${quote(added)}`);
      if (ticked.size) parts.push(`ticked ${quote(ticked.values())}`);
      if (unticked.size) parts.push(`unticked ${quote(unticked.values())}`);
      if (renamed.length) parts.push(`renamed ${renamed.join(", ")}`);
      if (moved.length) parts.push(`moved ${moved.join(", ")}`);
      if (removed.size) parts.push(`removed ${quote(removed.values())}`);

      const checklist = await this.checklists.items(trx, row.id);
      const after = { done: checklist.filter((c) => c.checked).length, total: checklist.length };
      if (parts.length) {
        await trx.updateTable("tasks").set({ updated_at: ts }).where("id", "=", row.id).execute();
        await this.activity.log(trx, {
          task_id: row.id,
          space_id: row.space_id,
          action: "checklist_edited",
          summary: `${this.scope.who} ${parts.join("; ")} on ${ref} (${after.done}/${after.total})`,
          changes: { checklist: [`${before.done}/${before.total}`, `${after.done}/${after.total}`] },
        });
      }
      // Nothing changed (everything was already in the requested state): no activity entry.
      return { task: ref, ...after, checklist };
    });
    return result;
  }
}
