import type { Db } from "../../shared/db.js";
import { invalid, notFound } from "@scaffold/platform-core";
import type { SpacesTable } from "./space.table.js";

/** Space lookups shared by every service that takes a space reference. */
export class SpaceRepository {
  /** By id, key, or name (case-insensitive). */
  async resolve(db: Db, ref: string): Promise<SpacesTable> {
    const r = ref.trim();
    const row =
      (await db.selectFrom("spaces").selectAll().where((eb) => eb.or([eb("id", "=", r), eb("key", "=", r.toUpperCase())])).executeTakeFirst()) ??
      (await db.selectFrom("spaces").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", r.toLowerCase())).executeTakeFirst());
    if (row) return row;
    const keys = (await db.selectFrom("spaces").select("key").where("archived_at", "is", null).execute()).map((s) => s.key);
    throw notFound(`Space "${r}"`, keys.length ? `Known spaces: ${keys.join(", ")}.` : "No spaces exist yet; create one with create_space.");
  }

  /** The given space, or the only one when there is exactly one. */
  async require(db: Db, ref?: string): Promise<SpacesTable> {
    if (ref) return this.resolve(db, ref);
    const all = await db.selectFrom("spaces").selectAll().where("archived_at", "is", null).execute();
    if (all.length === 1) return all[0]!;
    if (!all.length) throw invalid("No spaces exist yet.", "Create one with create_space first.");
    throw invalid("Specify `space`.", `Known spaces: ${all.map((s) => s.key).join(", ")}.`);
  }

  byId(db: Db, id: string) {
    return db.selectFrom("spaces").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  }

  /** A free key from a space name: initials of several words, or the first letters of one. */
  async deriveKey(db: Db, name: string): Promise<string> {
    const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    let base = words.length > 1 ? words.map((w) => w[0]).join("").slice(0, 4) : (words[0] ?? "TSK").slice(0, 3);
    if (!/^[A-Z]/.test(base)) base = `T${base}`;
    if (base.length < 2) base = `${base}X`;
    for (let i = 0; i < 100; i++) {
      const key = i === 0 ? base : `${base}${i + 1}`;
      const clash = await db.selectFrom("spaces").select("id").where("key", "=", key).executeTakeFirst();
      if (!clash) return key;
    }
    throw invalid("Could not derive a unique space key.", "Pass `key` explicitly.");
  }
}
