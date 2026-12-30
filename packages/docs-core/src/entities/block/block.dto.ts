import type { BlockError } from "./block-kind.js";

/** A block as `get_doc` lists it under `blocks` (docs/suite/docs.md §10.3). */
export interface BlockDTO {
  /** What `#block=<id>` links name; null when the block has none (it can't be linked). */
  id: string | null;
  kind: string;
  /** The slug of the innermost section holding it; null before the first heading. */
  section: string | null;
  /** Its first line in the page, from 1. */
  line: number;
  /** Why it couldn't be read or resolved; the page is read all the same. */
  error?: BlockError;
  /** Its content (resolved), or what parsing knows of it with `blocks: false`, by kind. */
  [field: string]: unknown;
}

/** A block's line in `get_doc`'s outline, under its section. */
export interface OutlineBlockDTO {
  id: string | null;
  kind: string;
  /** The kind's one-line description of it, e.g. "tasks: space DOCS: 7 tasks". */
  summary: string;
}
