/** A milestone's due date as the header shows it: a label ("Today", "Dec 20", ...), the full date for its title, and whether it's overdue. */
export interface MilestoneDue {
  label: string;
  title: string;
  overdue: boolean;
}

const DAY = 86_400_000;

/**
 * `due_at` is stored as midnight UTC of a calendar day (SCAFF-3), so it's read as that day, not as an
 * instant: its date part is taken as a local date and compared with today's local date. Reading the
 * instant in local time would show the day before west of UTC.
 */
export function milestoneDue(dueAt: string, now: Date = new Date()): MilestoneDue {
  const [y, m, d] = dueAt.slice(0, 10).split("-").map(Number);
  const due = new Date(y!, m! - 1, d!);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((due.getTime() - today.getTime()) / DAY);
  const label = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : due.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return { label, title: due.toLocaleDateString(), overdue: days < 0 };
}
