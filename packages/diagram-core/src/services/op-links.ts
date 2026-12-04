import { type Db, invalid, type LinkRegistry, ScaffoldError } from "@scaffold/platform-core";

/**
 * Checks the links ops set on nodes and edges through the link registry and turns each into the form
 * to store (platform.md §5; decisions.md D54): a link with a scheme no loaded module owns, or a
 * malformed one, is refused (VALIDATION naming the op, with the known schemes); a link to an existing
 * object is stored in its stable form (`task://TASKER-12` becomes `task://tsk_...`), which survives a
 * move or a slug change; a link to an object that doesn't exist is allowed and kept as given (an
 * agent may draw a task or doc before it is made), and reads flag it as missing. `file://` and
 * `https://` links are kept as they are.
 *
 * Runs before `applyOps`, on the raw ops: only arrays of strings in a `links` field are looked at,
 * and anything else is left for `applyOps`' own checks. Returns new ops; the input isn't changed.
 */
export async function normalizeOpLinks<T>(ops: readonly T[], links: LinkRegistry, db: Db<any>): Promise<T[]> {
  const uris = new Set<string>();
  ops.forEach((op, i) => {
    for (const uri of linksOf(op)) {
      try {
        links.parse(uri);
      } catch (e) {
        if (!(e instanceof ScaffoldError)) throw e;
        throw invalid(`Op ${i + 1} (${describeOp(op)}): ${e.message}`, e.hint ?? "Fix the link.");
      }
      uris.add(uri);
    }
  });
  if (!uris.size) return [...ops];
  const described = await links.describe([...uris], db);
  const stable = (uri: string) => described.get(uri)?.stable ?? uri;
  return ops.map((op) => (linksOf(op).length ? ({ ...op, links: (op as { links: string[] }).links.map(stable) } as T) : op));
}

function linksOf(op: unknown): string[] {
  const value = op && typeof op === "object" ? (op as { links?: unknown }).links : undefined;
  return Array.isArray(value) && value.every((l) => typeof l === "string") ? value : [];
}

function describeOp(op: unknown): string {
  const { op: name, id } = (op ?? {}) as { op?: unknown; id?: unknown };
  return typeof id === "string" ? `${String(name)} "${id}"` : String(name);
}
