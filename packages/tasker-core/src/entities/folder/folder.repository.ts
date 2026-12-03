import { invalid, notFound, TaskerError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import type { FoldersTable } from "./folder.table.js";

export class FolderRepository {
  constructor(private readonly spaces: SpaceRepository) {}

  forSpace(db: Db, spaceId: string, includeArchived = false): Promise<FoldersTable[]> {
    let q = db.selectFrom("folders").selectAll().where("space_id", "=", spaceId);
    if (!includeArchived) q = q.where("archived_at", "is", null);
    return q.orderBy("position").orderBy("id").execute();
  }

  /** By id, by name within `space` (archived folders included), or as "KEY/Folder name" (with `space`, KEY must be that space). */
  async resolve(db: Db, space: SpacesTable | null, ref: string): Promise<FoldersTable> {
    let r = ref.trim();
    const byId = await db.selectFrom("folders").selectAll().where("id", "=", r).executeTakeFirst();
    if (byId && (!space || byId.space_id === space.id)) return byId;
    /** A "KEY/" prefix naming another space than `space` (checked only when nothing matches, since a folder name may hold a "/"). */
    let otherKey: string | undefined;
    if (r.includes("/")) {
      const [key, ...rest] = r.split("/");
      if (!space) {
        space = await this.spaces.resolve(db, key!);
        r = rest.join("/").trim();
      } else if (key!.trim().toLowerCase() === space.key.toLowerCase()) {
        r = rest.join("/").trim();
      } else {
        otherKey = key!.trim();
      }
    }
    let q = db.selectFrom("folders").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", r.toLowerCase()));
    if (space) q = q.where("space_id", "=", space.id);
    const matches = await q.execute();
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      throw new TaskerError("AMBIGUOUS", `Several folders are named "${r}".`, 'Pass `space` too, use "KEY/Folder name", or pass the folder id.');
    }
    const options = space ? (await this.forSpace(db, space.id)).map((f) => `${f.name} (${f.id})`) : [];
    const other = otherKey ? await db.selectFrom("spaces").select("key").where("key", "=", otherKey.toUpperCase()).executeTakeFirst() : undefined;
    if (space && other) {
      throw invalid(
        `Folder "${ref.trim()}" is in ${other.key}, but the space here is ${space.key}.`,
        `A folder can't be used across spaces. Use space "${other.key}" (or drop the space filter), or a folder in ${space.key}${options.length ? `: ${options.join(", ")}` : ""}.`,
      );
    }
    throw notFound(
      `Folder "${r}"${space ? ` in ${space.key}` : ""}`,
      options.length ? `Folders: ${options.join(", ")}.` : space ? `${space.key} has no folders; create one with create_folder.` : "Use get_overview to see each space's folders.",
    );
  }

  async assertNameFree(db: Db, space: SpacesTable, name: string) {
    const dup = await db
      .selectFrom("folders")
      .select(["id", "name", "archived_at"])
      .where("space_id", "=", space.id)
      .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()))
      .executeTakeFirst();
    if (dup) {
      throw new TaskerError(
        "CONFLICT",
        `Folder "${dup.name}" already exists in ${space.key}${dup.archived_at ? " (archived)" : ""}.`,
        dup.archived_at
          ? `Restore it with update_folder (folder: "${dup.name}", archived: false), or pick another name.`
          : `Pick another name, or use the existing folder (${dup.id}).`,
      );
    }
  }

  /** A folder a list can go into: not archived. */
  assertOpen(folder: FoldersTable, space: SpacesTable) {
    if (folder.archived_at) {
      throw invalid(`Folder "${folder.name}" in ${space.key} is archived.`, `Restore it first with update_folder (folder: "${folder.name}", archived: false), or pick another folder.`);
    }
  }
}
