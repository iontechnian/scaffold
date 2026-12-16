import { invalid, notFound, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

/** A Tasker space as the runner module knows it: through its `space://` link, never by importing tasker-core. */
export interface SpaceRef {
  /** `spc_...` */
  id: string;
  key: string;
}

const REF = /^(?:[A-Za-z][A-Za-z0-9]*|spc_[0-9a-z]+)$/;
const HINT = "Pass the space's key (e.g. WEB) or id; GET /api/spaces or the web app's sidebar lists them.";

/**
 * Resolves a space key, id or `space://` link through the link registry (as GitHub does, D62): the
 * space resolver gives its stable form (`space://spc_...`) and readable one (`space://KEY`).
 * NOT_FOUND for a space that doesn't exist, VALIDATION for something that can't name one.
 */
export async function resolveSpace(links: LinkRegistry, db: Db, ref: string): Promise<SpaceRef> {
  const r = ref.trim();
  const target = r.toLowerCase().startsWith("space://") ? r.slice("space://".length) : r;
  if (!REF.test(target)) throw invalid(`"${r}" is not a space.`, HINT);
  const uri = `space://${target}`;
  const d = (await links.describe([uri], db)).get(uri);
  if (!d?.exists || !d.stable || !d.readable) throw notFound(`Space "${target}"`, HINT);
  return { id: d.stable.slice("space://".length), key: d.readable.slice("space://".length) };
}
