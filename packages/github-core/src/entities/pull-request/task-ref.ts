import { invalid, notFound, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

/** A Tasker task as GitHub knows it: through its `task://` link, never by importing tasker-core (D62). */
export interface TaskRef {
  /** `tsk_...` */
  id: string;
  /** `KEY-N` */
  ref: string;
  /** The task's space, `spc_...`. */
  spaceId: string;
  spaceKey: string;
}

const REF = /^(?:[A-Za-z][A-Za-z0-9]*-\d+|tsk_[0-9a-z]+)$/;
const HINT = 'Pass the task\'s ref (e.g. "WEB-12") or its task:// link; query_tasks finds it.';

/**
 * Resolves a task ref, id or `task://` link through the link registry: the task resolver gives its
 * stable form (`task://tsk_...`) and readable one (`task://KEY-N`), whose key names its space, which
 * the space resolver gives the id of. NOT_FOUND for a task that doesn't exist, VALIDATION for
 * something that can't name one.
 */
export async function resolveTask(links: LinkRegistry, db: Db, input: string): Promise<TaskRef> {
  const r = input.trim();
  const target = r.toLowerCase().startsWith("task://") ? r.slice("task://".length) : r;
  if (!REF.test(target)) throw invalid(`"${r}" is not a task.`, HINT);
  const uri = `task://${target}`;
  const d = (await links.describe([uri], db)).get(uri);
  if (!d?.exists || !d.stable || !d.readable) throw notFound(`Task "${target}"`, HINT);
  const ref = d.readable.slice("task://".length);
  const spaceKey = ref.slice(0, ref.lastIndexOf("-"));
  const spaceUri = `space://${spaceKey}`;
  const space = (await links.describe([spaceUri], db)).get(spaceUri);
  if (!space?.stable) throw notFound(`Space "${spaceKey}" of task ${ref}`, "get_overview lists the spaces; if the task's space is listed there, retry (the task may have just moved to another space).");
  return { id: d.stable.slice("task://".length), ref, spaceId: space.stable.slice("space://".length), spaceKey };
}
