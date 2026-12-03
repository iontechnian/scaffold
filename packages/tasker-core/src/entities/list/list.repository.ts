import { type Clock, notFound, TaskerError, type IdGenerator } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import { CLOSED_CATEGORIES } from "../status/status-category.js";
import type { ListDTO } from "./list.dto.js";
import type { ListsTable } from "./list.table.js";

export class ListRepository {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** By id, by name within `space`, or as "KEY/List name". */
  async resolve(db: Db, space: SpacesTable | null, ref: string): Promise<ListsTable> {
    let r = ref.trim();
    const byId = await db.selectFrom("lists").selectAll().where("id", "=", r).executeTakeFirst();
    if (byId) return byId;
    if (!space && r.includes("/")) {
      const [key, ...rest] = r.split("/");
      space = await this.spaces.resolve(db, key!);
      r = rest.join("/").trim();
    }
    let q = db.selectFrom("lists").selectAll().where((eb) => eb(eb.fn("lower", ["name"]), "=", r.toLowerCase()));
    if (space) q = q.where("space_id", "=", space.id);
    const matches = await q.execute();
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      throw new TaskerError("AMBIGUOUS", `Several lists are named "${r}".`, "Pass `space` too, use \"KEY/List name\", or pass the list id.");
    }
    const options = space
      ? (await db.selectFrom("lists").select(["id", "name"]).where("space_id", "=", space.id).where("archived_at", "is", null).execute()).map((l) => `${l.name} (${l.id})`)
      : [];
    throw notFound(`List "${r}"${space ? ` in ${space.key}` : ""}`, options.length ? `Lists: ${options.join(", ")}.` : "Use get_overview to see lists.");
  }

  /** One list as a ListDTO, with its open-task count and folder. */
  async dto(db: Db, id: string): Promise<ListDTO> {
    const row = await db
      .selectFrom("lists as l")
      .innerJoin("spaces as s", "s.id", "l.space_id")
      .leftJoin("folders as f", "f.id", "l.folder_id")
      .select(["l.id", "l.name", "l.description", "s.key", "f.id as folder_id", "f.name as folder_name"])
      .where("l.id", "=", id)
      .executeTakeFirstOrThrow();
    const open = await db
      .selectFrom("tasks as t")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .select((eb) => eb.fn.countAll().as("n"))
      .where("t.list_id", "=", id)
      .where("t.archived_at", "is", null)
      .where("st.category", "not in", [...CLOSED_CATEGORIES])
      .executeTakeFirst();
    return {
      id: row.id,
      space: row.key,
      name: row.name,
      description: row.description,
      open_tasks: Number(open?.n ?? 0),
      ...(row.folder_id ? { folder: { id: row.folder_id, name: row.folder_name! } } : {}),
    };
  }

  byId(db: Db, id: string) {
    return db.selectFrom("lists").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  }

  /** The space's first list, created as "General" if the space has none. */
  async defaultFor(db: Db, space: SpacesTable): Promise<ListsTable> {
    const first = await db.selectFrom("lists").selectAll().where("space_id", "=", space.id).where("archived_at", "is", null).orderBy("position").executeTakeFirst();
    if (first) return first;
    const ts = this.clock.now();
    const row: ListsTable = { id: this.ids.newId("lst"), space_id: space.id, name: "General", description: null, folder_id: null, position: 0, created_at: ts, updated_at: ts, archived_at: null };
    await db.insertInto("lists").values(row).execute();
    return row;
  }
}
