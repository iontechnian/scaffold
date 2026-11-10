/** "status To Do → Done; priority none → high" for activity summaries. */
export function describeChanges(changes: Record<string, [unknown, unknown]>): string {
  const fmt = (v: unknown) => (v === null || v === undefined || v === "" ? "none" : Array.isArray(v) ? `[${v.join(", ")}]` : typeof v === "object" ? "{...}" : String(v));
  return Object.entries(changes)
    .map(([k, [a, b]]) => (k === "description" || k === "metadata" ? `${k} edited` : `${k} ${fmt(a)} → ${fmt(b)}`))
    .join("; ");
}
