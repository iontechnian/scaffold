import { invalid } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { docUri } from "./doc-uri.js";
import type { DocNode } from "./doc.dto.js";
import type { DocsTable } from "./doc.table.js";

/** Gap between sibling positions, as for tasks, so a doc can be put between two without renumbering. */
export const POSITION_STEP = 1024;

/** The position after the last of a parent's children (archived ones included), for a doc placed last. */
export async function lastPosition(db: Db, collectionId: string, parentId: string | null): Promise<number> {
  let q = db.selectFrom("docs").select((eb) => eb.fn.max("position").as("max")).where("collection_id", "=", collectionId);
  q = parentId === null ? q.where("parent_id", "is", null) : q.where("parent_id", "=", parentId);
  const row = await q.executeTakeFirst();
  return (row?.max == null ? 0 : Number(row.max)) + POSITION_STEP;
}

/**
 * Checks that `doc` may go under `parent`: the same collection, and not itself or one of its own
 * descendants, which would cut the subtree off the tree. Walks up from the parent, one query per level.
 */
export async function checkMove(db: Db, doc: DocsTable, parent: DocsTable): Promise<void> {
  if (parent.collection_id !== doc.collection_id) {
    throw invalid(`A doc stays in its collection, so it can't move under "${parent.slug}" in another one.`, "Pick a parent in the same collection, or create the page in the other collection.");
  }
  let at: DocsTable | undefined = parent;
  while (at) {
    if (at.id === doc.id) {
      throw invalid(
        parent.id === doc.id ? `"${doc.slug}" can't be its own parent.` : `"${parent.slug}" is inside "${doc.slug}", so "${doc.slug}" can't move under it.`,
        "Pick a parent outside the doc's own subtree, or null for the top level.",
      );
    }
    at = at.parent_id === null ? undefined : await db.selectFrom("docs").selectAll().where("id", "=", at.parent_id).executeTakeFirst();
  }
}

/**
 * A collection's rows (ordered by position) as a nested tree. Without `includeArchived`, an
 * archived doc and its whole subtree are left out. Docs a page owns (its diagrams, docs.md §10.4)
 * are never in it: their page lists them as `diagrams`.
 */
export function buildTree(collectionKey: string, rows: readonly DocsTable[], includeArchived: boolean): DocNode[] {
  const children = new Map<string | null, DocsTable[]>();
  for (const row of rows) {
    const siblings = children.get(row.parent_id) ?? [];
    siblings.push(row);
    children.set(row.parent_id, siblings);
  }
  const build = (parentId: string | null): DocNode[] =>
    (children.get(parentId) ?? [])
      .filter((r) => r.owner_id === null && (includeArchived || r.archived_at === null))
      .map((r) => {
        const kids = build(r.id);
        return {
          id: r.id,
          slug: r.slug,
          uri: docUri(collectionKey, r.slug),
          kind: r.kind,
          title: r.title,
          position: r.position,
          version: r.version,
          child_count: kids.length,
          children: kids,
          ...(r.archived_at ? { archived: true } : {}),
        };
      });
  return build(null);
}

/** The descendants of `rootId` among a collection's rows (children, their children, ...), depth first in row order. */
export function descendantsOf(rows: readonly DocsTable[], rootId: string): DocsTable[] {
  const children = new Map<string, DocsTable[]>();
  for (const row of rows) {
    if (row.parent_id === null) continue;
    const siblings = children.get(row.parent_id) ?? [];
    siblings.push(row);
    children.set(row.parent_id, siblings);
  }
  const out: DocsTable[] = [];
  const walk = (id: string) => {
    for (const child of children.get(id) ?? []) {
      out.push(child);
      walk(child.id);
    }
  };
  walk(rootId);
  return out;
}
