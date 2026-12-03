/**
 * Ordering helpers for a task's attachments (decisions.md D43 (5)). A move is named by ids, not
 * indexes (the attachment moved and the one whose place it takes), so it means the same thing on a
 * list that was reread, re-sorted or changed by an agent meanwhile.
 */

/** `ids` with `id` moved to the place `target` has now; unchanged when either is missing or they're the same. */
export function moveById(ids: readonly string[], id: string, target: string): string[] {
  const next = [...ids];
  const from = next.indexOf(id);
  const to = next.indexOf(target);
  if (from < 0 || to < 0 || from === to) return next;
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** Whether two orders are the same. */
export const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** `list` in the order `ids` gives; attachments not named in it (added meanwhile) keep their place after them. */
export function inOrder<T extends { id: string }>(list: readonly T[], ids: readonly string[] | null): T[] {
  if (!ids) return [...list];
  const rank = new Map(ids.map((id, i) => [id, i]));
  return [...list].sort((a, b) => (rank.get(a.id) ?? ids.length) - (rank.get(b.id) ?? ids.length));
}
