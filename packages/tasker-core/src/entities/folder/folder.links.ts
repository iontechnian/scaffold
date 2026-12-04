import { chunk, invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const ID = /^fol_[0-9a-z]+$/;
/** `KEY/Folder name`: the space key, a slash, then the name as it is (any case, may hold spaces and slashes). */
const NAMED = /^([A-Za-z][A-Za-z0-9]*)\/(.+)$/s;

/** The readable form, or the stable one when the name can't sit in a link (a "#" would start a fragment). */
const readableOf = (key: string, name: string, id: string) => (name.includes("#") ? `folder://${id}` : `folder://${key}/${name}`);

/**
 * `folder://KEY/Folder name` and `folder://fol_...` (decisions.md D59): the readable form is the
 * space key and the folder's name, as people say it (names are unique within a space, ignoring
 * case); the stable form the id. `describe` also gives the folder's space as `parent`
 * (`space://spc_...`) and `archived`, so Docs can check that a collection's folder is open and in
 * the collection's own space without importing Tasker. Registered on `taskerModule.links`;
 * describes a batch in one query.
 */
export class FolderLinkResolver implements LinkResolver {
  readonly schemes = ["folder"] as const;

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    const named = NAMED.exec(link.target);
    if (link.scheme !== "folder" || link.fragment !== null || !(ID.test(link.target) || (named && named[2]!.trim()))) {
      throw invalid(`"${uri}" is not a folder link.`, 'Use folder://KEY/<folder name> (e.g. "folder://WEB/Releases") or folder://<folder id> (e.g. "folder://fol_...").');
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
        .selectFrom("folders as f")
        .innerJoin("spaces as s", "s.id", "f.space_id")
        .select(["f.id", "f.name", "f.space_id", "f.archived_at", "s.key"])
        .where((eb) =>
          eb.or([
            ...(ids.length ? [eb("f.id", "in", ids)] : []),
            // Both sides lowercased in SQL: SQLite's lower() folds ASCII only, so a JS-lowercased
            // "équipe" would never meet SQLite's lower("Équipe"); the exact name matches on every dialect.
            ...names.map((n) => eb.and([eb("s.key", "=", n.key), eb(eb.fn("lower", ["f.name"]), "=", eb.fn("lower", [eb.val(n.name)]))])),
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
          kind: "folder",
          title: row.name,
          stable: `folder://${row.id}`,
          readable: readableOf(row.key, row.name, row.id),
          parent: `space://${row.space_id}`,
          ...(row.archived_at ? { archived: true } : {}),
        });
      }
    }
    return out;
  }
}
