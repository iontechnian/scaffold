/**
 * The kinds of object attachments go on (decisions.md D38 (3), D61), by the scheme of their link,
 * each resolved through the platform's link registry so Docs never imports the module that owns
 * it. A new subject is one entry here, a `LinkResolver` for its scheme in its module, and (to place
 * the entries in its history) a case in that module's `SubjectActivityPort`.
 */
export interface SubjectKind {
  /** "task", "list": the object's noun in messages. */
  noun: string;
  /** How a subject reads in summaries and messages, from its readable link. */
  name(readable: string): string;
  /** Where an agent sees a subject's attachments, for hints. */
  listedBy: string;
  /** The hint when no such subject exists. */
  missing: string;
}

export const SUBJECT_KINDS: ReadonlyMap<string, SubjectKind> = new Map<string, SubjectKind>([
  [
    "task",
    {
      noun: "task",
      name: (readable) => readable.replace(/^task:\/\//, ""),
      listedBy: "get_task lists the task's attachments",
      missing: "Check the ref with query_tasks or get_overview; attachments go on tasks that exist.",
    },
  ],
  [
    "list",
    {
      noun: "list",
      name: (readable) => `list ${readable.replace(/^list:\/\//, "")}`,
      listedBy: "list_attachments lists the list's attachments",
      missing: "get_overview lists each space's lists; pass list://KEY/<list name> or list://<list id>.",
    },
  ],
]);

/** The subject forms attach and detach take, for hints. */
export const SUBJECT_FORMS = 'a task\'s ref ("TASKER-12") or link ("task://TASKER-12"), or a list\'s link ("list://TASKER/Beta launch", a milestone)';
