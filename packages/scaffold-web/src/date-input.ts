/**
 * Whether a date input's value is a complete, plausible day to save: "YYYY-MM-DD" with a year from
 * 1000 on. A browser's date input reports "0002-12-20", "0020-12-20", ... while a year is typed.
 */
export function isCompleteDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1000 && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}
