import type { ActivityEntry } from "@scaffold/platform-core";

/**
 * The subject URI of a Tasker activity entry (docs/suite/platform.md §6): its task, or else its
 * space, by id (`task://tsk_...`, `space://spc_...`), since ids stay stable when a task moves to
 * another space or a space's key changes. Tasker's `ActivityLogger` applies it to every entry that
 * doesn't name a subject itself; entries about neither (agent registration, instance-wide views)
 * get none.
 */
export function taskerActivitySubject(entry: ActivityEntry): string | null {
  if (entry.task_id) return `task://${entry.task_id}`;
  if (entry.space_id) return `space://${entry.space_id}`;
  return null;
}
