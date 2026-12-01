import type { Db } from "../../shared/db.js";
import { notFound, TaskerError } from "@scaffold/platform-core";
import type { SpacesTable } from "../space/space.table.js";
import type { ViewDTO } from "./view.dto.js";
import { viewDto } from "./view.mapper.js";
import type { SavedViewsTable } from "./view.table.js";

export class ViewRepository {
  query(db: Db) {
    return db
      .selectFrom("saved_views as v")
      .leftJoin("spaces as s", "s.id", "v.scope")
      .select(["v.id", "v.name", "v.scope", "v.filters", "v.position", "v.created_by", "v.created_at", "v.updated_at", "s.key as space_key"]);
  }

  async byId(db: Db, id: string): Promise<ViewDTO> {
    return viewDto(await this.query(db).where("v.id", "=", id).executeTakeFirstOrThrow());
  }

  /** A view by id, by "KEY/name", or by name (case-insensitive) when that is unambiguous. */
  async resolve(db: Db, ref: string): Promise<SavedViewsTable> {
    const r = ref.trim();
    if (r.startsWith("view_")) {
      const row = await db.selectFrom("saved_views").selectAll().where("id", "=", r).executeTakeFirst();
      if (row) return row;
    }
    let name = r;
    let scope: string | null = null;
    const slash = r.indexOf("/");
    if (slash > 0) {
      const sp = await db.selectFrom("spaces").select("id").where("key", "=", r.slice(0, slash).trim().toUpperCase()).executeTakeFirst();
      if (sp) {
        scope = sp.id;
        name = r.slice(slash + 1).trim();
      }
    }
    let q = db.selectFrom("saved_views").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()));
    if (scope) q = q.where("scope", "=", scope);
    const matches = await q.execute();
    if (matches.length === 1) return matches[0]!;
    const all = (await this.query(db).orderBy("v.name").execute()).map(viewDto);
    const label = (v: ViewDTO) => (v.space ? `${v.space}/${v.name}` : v.name);
    if (matches.length > 1) {
      const options = all.filter((v) => matches.some((m) => m.id === v.id)).map((v) => `"${label(v)}" (${v.id})`);
      throw new TaskerError("AMBIGUOUS", `Several saved views are named "${name}".`, `Use "KEY/name" or the view id: ${options.join(", ")}.`);
    }
    throw notFound(
      `Saved view "${r}"`,
      all.length ? `Saved views: ${all.map((v) => `"${label(v)}"`).join(", ")}.` : "No saved views exist yet; people save them from the web UI.",
    );
  }

  async assertNameFree(db: Db, scope: string, name: string, sp: SpacesTable | null, exceptId?: string) {
    let q = db
      .selectFrom("saved_views")
      .select(["id", "name"])
      .where("scope", "=", scope)
      .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()));
    if (exceptId) q = q.where("id", "!=", exceptId);
    const dup = await q.executeTakeFirst();
    if (dup) {
      throw new TaskerError(
        "CONFLICT",
        `A saved view named "${dup.name}" already exists ${sp ? `in ${sp.key}` : "instance-wide"}.`,
        `Pick another name, or update the existing view (${dup.id}) instead.`,
      );
    }
  }
}
