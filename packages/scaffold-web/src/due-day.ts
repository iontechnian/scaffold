/** A due date as the app shows it: a label ("Today", "Dec 20", ...), the full date for its title, and whether it's overdue. */
export interface DueDay {
  label: string;
  title: string;
  overdue: boolean;
}

const DAY = 86_400_000;

/**
 * A task's or a milestone's `due_at`. A date-only due date is stored as midnight UTC of a calendar day
 * (SCAFF-3), so a value ending in `T00:00:00.000Z` is read as that day, not as an instant: its date part is
 * taken as a local date. Reading it in local time would show the day before west of UTC (SCAFF-11). Any
 * other value is a real instant (a due time), read in local time, so 17:00 in Los Angeles stays that day
 * there though it's the next day in UTC. The rule matches `dueText` in tasker-core's `list-activity.ts`.
 */
export function dueDay(dueAt: string, now: Date = new Date()): DueDay {
  const due = dueDate(dueAt);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((due.getTime() - today.getTime()) / DAY);
  const label = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : due.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return { label, title: due.toLocaleDateString(), overdue: days < 0 };
}

/** The local calendar day a `due_at` falls on (see `dueDay`). */
function dueDate(dueAt: string): Date {
  if (dueAt.endsWith("T00:00:00.000Z")) {
    const [y, m, d] = dueAt.slice(0, 10).split("-").map(Number);
    return new Date(y!, m! - 1, d!);
  }
  const at = new Date(dueAt);
  return new Date(at.getFullYear(), at.getMonth(), at.getDate());
}

/** A task's due date as its row or card shows it: never overdue once the task is done or cancelled. */
export function taskDueDay(task: { due_at: string | null; status_category: string }, now: Date = new Date()): DueDay | null {
  if (!task.due_at) return null;
  const due = dueDay(task.due_at, now);
  const closed = task.status_category === "done" || task.status_category === "cancelled";
  return closed ? { ...due, overdue: false } : due;
}
