export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const priorityToInt = (p: Priority): number => PRIORITIES.indexOf(p) + 1;
export const intToPriority = (n: number | null): Priority | null => (n ? (PRIORITIES[n - 1] ?? null) : null);
