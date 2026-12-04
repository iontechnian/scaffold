import { chunk, invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const ID = /^lst_[0-9a-z]+$/;
/** `KEY/List name`: the space key, a slash, then the name as it is (any case, may hold spaces and slashes). */
const NAMED = /^([A-Za-z][A-Za-z0-9]*)\/(.+)$/s;

/** The readable form, or the stable one when the name can't sit in a link (a "#" would start a fragment). */
const readableOf = (key: string, name: string, id: string) => (name.includes("#") ? `list://${id}` : `list://${key}/${name}`);

/**
 * `list://KEY/List name` and `list://lst_...` (SCAFF-9, decisions.md D60), laid out like
 * `folder://` (D59): the readable form is the space key and the list's name (names are unique
 * within a space, ignoring case, archived lists included), the stable form the id. `describe` also
 * gives the list's space as `parent` and `archived`. Docs attaches files to lists (milestones)
 * through it without importing Tasker. Registered on `taskerModule.links`; describes a batch in
 * one query.
 */
export class ListLinkResolver implements LinkResolver {
  readonly schemes = ["list"] as const;

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    const named = NAMED.exec(link.target);
    if (link.scheme !== "list" || link.fragment !== null || !(ID.test(link.target) || (named && named[2]!.trim()))) {
      throw invalid(`"${uri}" is not a list link.`, 'Use list://KEY/<list name> (e.g. "list://WEB/Beta launch") or list://<list id> (e.g. "list://lst_...").');
    }
    return link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    // One query per 500 links (the parameter limit `chunk` keeps under), i.e. one for any real batch.
    for (const part of chunk([...links])) {
      const ids = part.filter((l) => ID.test(l.target)).map((l) => l.target);
      const names = part.flatMap((l) => {
        const m = ID.test(l.target) ? null : NAMED.exec(l.target);
        return m ? [{ key: m[1]!.toUpperCase(), name: m[2]!.trim() }] : [];
      });
      const rows = await db
        .selectFrom("lists as l")
        .innerJoin("spaces as s", "s.id", "l.space_id")
        .select(["l.id", "l.name", "l.space_id", "l.archived_at", "s.key"])
        .where((eb) =>
          eb.or([
            ...(ids.length ? [eb("l.id", "in", ids)] : []),
            // Both sides lowercased in SQL, as folder:// does (SQLite's lower() folds ASCII only).
            ...names.map((n) => eb.and([eb("s.key", "=", n.key), eb(eb.fn("lower", ["l.name"]), "=", eb.fn("lower", [eb.val(n.name)]))])),
          ]),
        )
        .execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const byName = new Map(rows.map((r) => [`${r.key}/${r.name.toLowerCase()}`, r]));
      for (const link of part) {
        const m = ID.test(link.target) ? null : NAMED.exec(link.target);
        const row = m ? byName.get(`${m[1]!.toUpperCase()}/${m[2]!.trim().toLowerCase()}`) : byId.get(link.target);
        if (!row) continue;
        out.set(link.uri, {
          kind: "list",
          title: row.name,
          stable: `list://${row.id}`,
          readable: readableOf(row.key, row.name, row.id),
          parent: `space://${row.space_id}`,
          ...(row.archived_at ? { archived: true } : {}),
        });
      }
    }
    return out;
  }
}
