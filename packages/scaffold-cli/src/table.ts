/** A short table for the terminal: one column per key of the first row, "-" for an empty value. */
export function table(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "(none)";
  const keys = Object.keys(rows[0]!);
  const cell = (v: unknown) => (v === null || v === undefined || v === "" ? "-" : String(v));
  const width = keys.map((k) => Math.max(k.length, ...rows.map((r) => cell(r[k]).length)));
  const line = (vals: string[]) => vals.map((v, i) => v.padEnd(width[i]!)).join("  ").trimEnd();
  return [line(keys), ...rows.map((r) => line(keys.map((k) => cell(r[k]))))].join("\n");
}

/** An ISO timestamp to the minute, for a table. */
export const minute = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace("T", " ") : null);
