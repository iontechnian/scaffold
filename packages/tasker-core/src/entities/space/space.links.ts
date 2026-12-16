import { chunk, invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const KEY = /^[A-Za-z][A-Za-z0-9]*$/;
const ID = /^spc_[0-9a-z]+$/;

/**
 * `space://KEY` and `space://spc_...` (docs/suite/platform.md §5): the readable form is the key
 * (`space://TASKER`), the stable form the id; `archived` when the space is (GitHub leaves archived
 * spaces out of matching PRs to tasks, github.md §4). Registered on `taskerModule.links`; describes a
 * batch in one query.
 */
export class SpaceLinkResolver implements LinkResolver {
  readonly schemes = ["space"] as const;

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    if (link.scheme !== "space" || link.fragment !== null || !(ID.test(link.target) || KEY.test(link.target))) {
      throw invalid(`"${uri}" is not a space link.`, 'Use space://KEY (e.g. "space://TASKER") or space://<space id> (e.g. "space://spc_...").');
    }
    return link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    // One query per 500 links (the parameter limit `chunk` keeps under), i.e. one for any real batch.
    for (const part of chunk([...links])) {
      const ids = part.filter((l) => ID.test(l.target)).map((l) => l.target);
      const keys = part.filter((l) => !ID.test(l.target)).map((l) => l.target.toUpperCase());
      const rows = await db
        .selectFrom("spaces")
        .select(["id", "key", "name", "archived_at"])
        .where((eb) => eb.or([...(ids.length ? [eb("id", "in", ids)] : []), ...(keys.length ? [eb("key", "in", keys)] : [])]))
        .execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const byKey = new Map(rows.map((r) => [r.key, r]));
      for (const link of part) {
        const row = byId.get(link.target) ?? byKey.get(link.target.toUpperCase());
        if (row) out.set(link.uri, { kind: "space", title: row.name, stable: `space://${row.id}`, readable: `space://${row.key}`, ...(row.archived_at ? { archived: true } : {}) });
      }
    }
    return out;
  }
}
