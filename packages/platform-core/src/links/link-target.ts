/** What a resolver knows about one existing linked object. */
export interface LinkTarget {
  /** What the object is, e.g. "task", "space", "doc", "asset". */
  kind: string;
  /** A human-readable title (a task's title, a space's name). */
  title: string;
  /** The form to store: survives renames, e.g. `task://tsk_...`. */
  stable: string;
  /** The form to show: what people and agents type, e.g. `task://TASKER-12`. */
  readable: string;
}
