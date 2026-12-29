/**
 * The smallest single change turning `from` into `to` (what's left after their common start and
 * end), so text the draft rewrites outside the editor (an upload's placeholder becoming its link)
 * goes in without moving the cursor or losing undo history for the rest.
 */
export function textChange(from: string, to: string): { from: number; to: number; insert: string } {
  let start = 0;
  const max = Math.min(from.length, to.length);
  while (start < max && from.charCodeAt(start) === to.charCodeAt(start)) start++;
  let end = 0;
  while (end < max - start && from.charCodeAt(from.length - 1 - end) === to.charCodeAt(to.length - 1 - end)) end++;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}
