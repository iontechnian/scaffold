import { TaskerError } from "@scaffold/platform-core";
import type { ChecklistProgress } from "./checklist.dto.js";
import type { ChecklistItemsTable } from "./checklist.table.js";

export function progressOf(items: { checked: number }[]): ChecklistProgress {
  return { done: items.filter((i) => Number(i.checked) === 1).length, total: items.length };
}

/** Shorten item text for activity summaries and hints. */
export const clip = (t: string) => (t.length > 60 ? `${t.slice(0, 57)}...` : t);

/** Find a checklist item by 1-based index, id, or exact text (case-insensitive when unambiguous). */
export function resolveChecklistItem(items: ChecklistItemsTable[], ref: string | number, taskRef: string): ChecklistItemsTable {
  const fail = (message: string, code: "NOT_FOUND" | "AMBIGUOUS" = "NOT_FOUND") =>
    new TaskerError(
      code,
      message,
      items.length
        ? `Refer to an item by its index, exact text or id. ${taskRef} has: ${items.map((it, i) => `${i + 1}. "${clip(it.text)}"${Number(it.checked) === 1 ? " [x]" : ""}`).join(", ")}.`
        : `${taskRef} has no checklist items yet; add some with edit_checklist (add).`,
    );
  const byIndex = (n: number) => {
    const it = items[n - 1];
    if (!it) throw fail(`${taskRef} has no checklist item ${n}${items.length ? ` (it has ${items.length})` : ""}.`);
    return it;
  };
  if (typeof ref === "number") return byIndex(ref);
  const r = ref.trim();
  if (r.startsWith("chk_")) {
    const it = items.find((i) => i.id === r);
    if (!it) throw fail(`Checklist item ${r} is not on ${taskRef}.`);
    return it;
  }
  for (const match of [items.filter((i) => i.text === r), items.filter((i) => i.text.toLowerCase() === r.toLowerCase())]) {
    if (match.length === 1) return match[0]!;
    if (match.length > 1) throw fail(`Several checklist items on ${taskRef} read "${r}"; use its index or id instead.`, "AMBIGUOUS");
  }
  if (/^\d+$/.test(r)) return byIndex(Number(r));
  throw fail(`No checklist item "${r}" on ${taskRef}.`);
}
