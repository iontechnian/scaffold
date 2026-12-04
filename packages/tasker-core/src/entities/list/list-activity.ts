import { describeChanges } from "@scaffold/platform-core";

type Changes = Record<string, [unknown, unknown]>;

/** A due date for summaries: the day when it's midnight UTC (how a date-only input is stored), else the timestamp. */
export function dueText(iso: string): string {
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}

/** What `updateList` did, after "<who> ": moves, milestone and due-date changes in words, the rest as field changes. */
export function describeListUpdate(name: string, key: string, changes: Changes): string {
  const { milestone, due_at, ...rest } = changes;
  if (rest.folder && !milestone && !due_at && Object.keys(rest).length === 1) {
    const [from, to] = rest.folder;
    return to ? `moved list "${name}" in ${key} into folder "${to}"` : `moved list "${name}" in ${key} out of folder "${from}"`;
  }
  const due = due_at?.[1] as string | null | undefined;
  let head: string;
  if (milestone) {
    head = milestone[1] ? `made list "${name}" in ${key} a milestone` : `made milestone "${name}" in ${key} a plain list`;
    if (due_at) head += due ? `, due ${dueText(due)}` : ", no due date";
  } else if (due_at) {
    head = due ? `set the due date of list "${name}" in ${key} to ${dueText(due)}` : `cleared the due date of list "${name}" in ${key}`;
  } else {
    return `updated list "${name}" in ${key}: ${describeChanges(rest)}`;
  }
  return Object.keys(rest).length ? `${head}; ${describeChanges(rest)}` : head;
}

/** What `createList` did, after "<who> ". */
export function describeListCreate(name: string, key: string, milestone: boolean, dueAt: string | null, folder: string | null): string {
  const what = milestone ? `milestone "${name}" in ${key}` : `list "${name}" in ${key}`;
  return `created ${what}${dueAt ? `, due ${dueText(dueAt)}` : ""}${folder ? ` (folder "${folder}")` : ""}`;
}
