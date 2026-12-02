import { chunk, invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const REF = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/;
const ID = /^tsk_[0-9a-z]+$/;

/**
 * `task://REF` and `task://tsk_...` (docs/suite/platform.md §5): the readable form is the ref
 * (`task://TASKER-12`), the stable form the id, since a task keeps its id when it moves space.
 * Registered on `taskerModule.links`; describes a batch in one query.
 */
export class TaskLinkResolver implements LinkResolver {
  readonly schemes = ["task"] as const;

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    if (link.scheme !== "task" || link.fragment !== null || !(REF.test(link.target) || ID.test(link.target))) {
      throw invalid(`"${uri}" is not a task link.`, 'Use task://REF (e.g. "task://TASKER-12") or task://<task id> (e.g. "task://tsk_...").');
    }
    return link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    // One query per 500 links (the parameter limit `chunk` keeps under), i.e. one for any real batch.
    for (const part of chunk([...links])) {
      const ids = part.filter((l) => ID.test(l.target)).map((l) => l.target);
      const refs = part.flatMap((l) => {
        const m = REF.exec(l.target);
        return m ? [{ key: m[1]!.toUpperCase(), number: Number(m[2]) }] : [];
      });
      const rows = await db
        .selectFrom("tasks as t")
        .innerJoin("spaces as s", "s.id", "t.space_id")
        .select(["t.id", "t.number", "t.title", "s.key"])
        .where((eb) =>
          eb.or([
            ...(ids.length ? [eb("t.id", "in", ids)] : []),
            ...refs.map((r) => eb.and([eb("s.key", "=", r.key), eb("t.number", "=", r.number)])),
          ]),
        )
        .execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const byRef = new Map(rows.map((r) => [`${r.key}-${r.number}`, r]));
      for (const link of part) {
        const row = byId.get(link.target) ?? byRef.get(link.target.toUpperCase());
        if (row) out.set(link.uri, { kind: "task", title: row.title, stable: `task://${row.id}`, readable: `task://${row.key}-${row.number}` });
      }
    }
    return out;
  }
}
