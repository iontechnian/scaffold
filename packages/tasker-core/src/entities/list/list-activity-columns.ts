import { splitLink, type Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const ID = /^lst_[0-9a-z]+$/;

/**
 * Tasker's side of Docs' `SubjectActivityPort` for lists (decisions.md D38, D60): for an entry about
 * something attached to a list (`list://lst_...`), the list's `space_id`, so the entry shows under
 * `get_activity`'s space filter, as the list's own changes do. `{}` for anything else.
 */
export class ListActivityColumns {
  async columns(db: PlatformDb<any>, subject: string): Promise<{ space_id?: string }> {
    const link = splitLink(subject);
    if (link.scheme !== "list" || !ID.test(link.target)) return {};
    const row = await (db as Db).selectFrom("lists").select("space_id").where("id", "=", link.target).executeTakeFirst();
    return row ? { space_id: row.space_id } : {};
  }
}
