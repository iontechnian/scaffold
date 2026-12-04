/** What the link registry says about one link (snake_case, like every API DTO). */
export interface LinkDescription {
  /** The URI as given. */
  uri: string;
  scheme: string;
  /** False for schemes accepted without checking (`file://`, `https://`); then `exists` is null. */
  checked: boolean;
  /** Whether the linked object exists; null when the scheme isn't checked. */
  exists: boolean | null;
  /** e.g. "task", "space"; "file" or "web" for unchecked schemes; null when missing. */
  kind: string | null;
  /** The object's title; null when missing or unchecked. */
  title: string | null;
  /** The form to store (e.g. `task://tsk_...`); null when missing. Unchecked links are their own stable form. */
  stable: string | null;
  /** The form to show (e.g. `task://TASKER-12`); null when missing. Unchecked links are their own readable form. */
  readable: string | null;
  /** The stable link of the object it sits in (a folder's `space://spc_...`); present only when the resolver gives one. */
  parent?: string;
  /** Present (true) only for an existing object that is archived, when its resolver says so. */
  archived?: boolean;
}
