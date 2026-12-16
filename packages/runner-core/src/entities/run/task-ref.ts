import { invalid, notFound, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

/** A Tasker task as the runner module knows it: through its `task://` link, never by importing tasker-core (D74). */
export interface TaskRef {
  /** `tsk_...` */
  id: string;
  /** `KEY-N` */
  ref: string;
  /** Its space's id, `spc_...`. */
  spaceId: string;
  /** Whether its space is archived. */
  spaceArchived: boolean;
}

const REF = /^(?:[A-Za-z][A-Za-z0-9]*-\d+|tsk_[0-9a-z]+)$/;
const HINT = 'Pass the task\'s ref (e.g. "WEB-12") or its task:// link; query_tasks or GET /api/tasks finds it.';

/**
 * Resolves a task ref, id or `task://` link through the link registry, as GitHub does (D62): the
 * task resolver gives its stable form (`task://tsk_...`) and readable one (`task://KEY-N`), whose key
 * names its space, which the space resolver gives the id of. NOT_FOUND for a task that doesn't
 * exist, VALIDATION for something that can't name one.
 */
export async function resolveTask(links: LinkRegistry, db: Db, input: string): Promise<TaskRef> {
  const r = input.trim();
  const target = r.toLowerCase().startsWith("task://") ? r.slice("task://".length) : r;
  if (!REF.test(target)) throw invalid(`"${r}" is not a task.`, HINT);
  const uri = `task://${target}`;
  const d = (await links.describe([uri], db)).get(uri);
  if (!d?.exists || !d.stable || !d.readable) throw notFound(`Task "${target}"`, HINT);
  const ref = d.readable.slice("task://".length);
  const spaceUri = `space://${ref.slice(0, ref.lastIndexOf("-"))}`;
  const space = (await links.describe([spaceUri], db)).get(spaceUri);
  if (!space?.stable) throw notFound(`The space of task ${ref}`, "Retry: the task may have just moved to another space.");
  return { id: d.stable.slice("task://".length), ref, spaceId: space.stable.slice("space://".length), spaceArchived: space.archived === true };
}

/** The readable refs of these task ids (`tsk_...` to `KEY-N`), in one batch; a task that no longer exists is left out. */
export async function taskRefs(links: LinkRegistry, db: Db, taskIds: readonly string[]): Promise<Map<string, { ref: string; title: string | null }>> {
  const uris = [...new Set(taskIds)].map((id) => `task://${id}`);
  const described = uris.length ? await links.describe(uris, db) : new Map();
  const out = new Map<string, { ref: string; title: string | null }>();
  for (const uri of uris) {
    const d = described.get(uri);
    if (d?.exists && d.readable) out.set(uri.slice("task://".length), { ref: d.readable.slice("task://".length), title: d.title ?? null });
  }
  return out;
}
