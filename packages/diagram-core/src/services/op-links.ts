import type { Db, LinkRegistry } from "@scaffold/platform-core";
import { stableLinks } from "./stable-links.js";

/**
 * Checks the links ops set on nodes and edges through the link registry and turns each into the form
 * to store (`stableLinks`; decisions.md D55): an unknown scheme or a malformed link is VALIDATION
 * naming the op, a link to an existing object is stored stable, one to a missing object is kept, and
 * duplicates are dropped.
 *
 * Runs before `applyOps`, on the raw ops: only arrays of strings in a `links` field are looked at,
 * and anything else is left for `applyOps`' own checks. Returns new ops; the input isn't changed.
 */
export async function normalizeOpLinks<T>(ops: readonly T[], links: LinkRegistry, db: Db<any>): Promise<T[]> {
  const withLinks = ops.map((op, i) => ({ op, i, links: linksOf(op) })).filter((o) => o.links.length);
  if (!withLinks.length) return [...ops];
  const stable = await stableLinks(
    withLinks.map((o) => ({ owner: `Op ${o.i + 1} (${describeOp(o.op)})`, links: o.links })),
    links,
    db,
  );
  const out = [...ops];
  withLinks.forEach((o, k) => (out[o.i] = { ...o.op, links: stable[k] } as T));
  return out;
}

function linksOf(op: unknown): string[] {
  const value = op && typeof op === "object" ? (op as { links?: unknown }).links : undefined;
  return Array.isArray(value) && value.every((l) => typeof l === "string") ? value : [];
}

function describeOp(op: unknown): string {
  const { op: name, id } = (op ?? {}) as { op?: unknown; id?: unknown };
  return typeof id === "string" ? `${String(name)} "${id}"` : String(name);
}
