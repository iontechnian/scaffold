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
  /**
   * The stable link of the object this one sits in, for kinds that have one (a folder's
   * `space://spc_...`), so another module can check where it is without importing its owner.
   */
  parent?: string;
  /** True when the object exists but is archived; omitted otherwise. */
  archived?: boolean;
}
