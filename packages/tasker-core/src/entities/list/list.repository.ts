import { type Clock, invalid, notFound, TaskerError, type IdGenerator } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import { CLOSED_CATEGORIES } from "../status/status-category.js";
import type { ListDTO } from "./list.dto.js";
import type { ListsTable } from "./list.table.js";
import { withMilestoneProgress } from "./milestone-progress.js";

export class ListRepository {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /**
   * By id, by name within `space`, or as "KEY/List name". With `space`, an id must be in that space,
   * and a "KEY/" prefix naming that same space is accepted.
   */
  async resolve(db: Db, space: SpacesTable | null, ref: string): Promise<ListsTable> {
    let r = ref.trim();
    const byId = await db.selectFrom("lists").selectAll().where("id", "=", r).executeTakeFirst();
    if (byId) {
      if (space && byId.space_id !== space.id) {
        const other = await this.spaces.byId(db, byId.space_id);
        throw invalid(
          `List "${byId.name}" (${byId.id}) is in ${other.key}, not ${space.key}.`,
          `Lists can't be used across spaces. Pass space "${other.key}", or a list in ${space.key} (get_overview lists them).`,
        );
      }
      return byId;
    }
    if (r.includes("/")) {
      const [key, ...rest] = r.split("/");
      if (!space) {
        space = await this.spaces.resolve(db, key!);
        r = rest.join("/").trim();
      } else if (key!.trim().toLowerCase() === space.key.toLowerCase()) {
        r = rest.join("/").trim();
      }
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

  /** One list as a ListDTO, with its open-task count, folder and, for a milestone, its progress. */
  async dto(db: Db, id: string): Promise<ListDTO> {
    const row = await this.dtoRows(db).where("l.id", "=", id).executeTakeFirstOrThrow();
    const open = await this.openCounts(db).where("t.list_id", "=", id).execute();
    const [dto] = await withMilestoneProgress(db, [toDto(row, Number(open[0]?.n ?? 0))]);
    return dto!;
  }

  /**
   * A space's open lists (those in an archived folder included), or with `archived` only its archived
   * ones, as ListDTOs in position order: two queries however many lists there are (TASKER-44), and a
   * third for milestones' progress when there are any (SCAFF-3).
   */
  async dtosForSpace(db: Db, spaceId: string, archived: boolean): Promise<ListDTO[]> {
    const rows = await this.dtoRows(db)
      .where("l.space_id", "=", spaceId)
      .where("l.archived_at", archived ? "is not" : "is", null)
      .orderBy("l.position")
      .orderBy("l.id")
      .execute();
    if (!rows.length) return [];
    const open = await this.openCounts(db).where("t.space_id", "=", spaceId).execute();
    const n = new Map(open.map((o) => [o.list_id, Number(o.n)]));
    return withMilestoneProgress(db, rows.map((r) => toDto(r, n.get(r.id) ?? 0)));
  }

  /** How many of the space's lists are archived themselves (not counting lists hidden by an archived folder). */
  async archivedCount(db: Db, spaceId: string): Promise<number> {
    const r = await db.selectFrom("lists").select((eb) => eb.fn.countAll().as("n")).where("space_id", "=", spaceId).where("archived_at", "is not", null).executeTakeFirst();
    return Number(r?.n ?? 0);
  }

  private dtoRows(db: Db) {
    return db
      .selectFrom("lists as l")
      .innerJoin("spaces as s", "s.id", "l.space_id")
      .leftJoin("folders as f", "f.id", "l.folder_id")
      .select(["l.id", "l.name", "l.description", "l.milestone", "l.due_at", "s.key", "f.id as folder_id", "f.name as folder_name"]);
  }

  /** Open (not closed, not archived) tasks per list. */
  private openCounts(db: Db) {
    return db
      .selectFrom("tasks as t")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .select(["t.list_id", (eb) => eb.fn.countAll().as("n")])
      .where("t.archived_at", "is", null)
      .where("st.category", "not in", [...CLOSED_CATEGORIES])
      .groupBy("t.list_id");
  }

  byId(db: Db, id: string) {
    return db.selectFrom("lists").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
  }

  /**
   * The space's first visible list (not archived, not in an archived folder). If there is none, a new
   * list directly in the space, named "General" or, when an archived list already has that name,
   * "General 2", "General 3", ... so name lookups stay unambiguous. Archived lists stay archived.
   */
  async defaultFor(db: Db, space: SpacesTable): Promise<ListsTable> {
    const first = await db
      .selectFrom("lists as l")
      .leftJoin("folders as f", "f.id", "l.folder_id")
      .selectAll("l")
      .where("l.space_id", "=", space.id)
      .where("l.archived_at", "is", null)
      .where("f.archived_at", "is", null)
      .orderBy("l.position")
      .executeTakeFirst();
    if (first) return first;
    const taken = new Set(
      (await db.selectFrom("lists").select("name").where("space_id", "=", space.id).execute()).map((l) => l.name.toLowerCase()),
    );
    let name = "General";
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `General ${n}`;
    const max = await db.selectFrom("lists").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
    const ts = this.clock.now();
    const row: ListsTable = {
      id: this.ids.newId("lst"),
      space_id: space.id,
      name,
      description: null,
      folder_id: null,
      milestone: 0,
      due_at: null,
      position: Number(max?.p ?? -1) + 1,
      created_at: ts,
      updated_at: ts,
      archived_at: null,
    };
    await db.insertInto("lists").values(row).execute();
    return row;
  }
}

interface ListDtoRow {
  id: string;
  name: string;
  description: string | null;
  milestone: number;
  due_at: string | null;
  key: string;
  folder_id: string | null;
  folder_name: string | null;
}

function toDto(row: ListDtoRow, openTasks: number): ListDTO {
  return {
    id: row.id,
    space: row.key,
    name: row.name,
    description: row.description,
    open_tasks: openTasks,
    ...milestoneFields(row),
    ...(row.folder_id ? { folder: { id: row.folder_id, name: row.folder_name! } } : {}),
  };
}

/** ListDTO.milestone and due_at from a list row (SCAFF-3); shared with SpaceMapper. */
export function milestoneFields(row: { milestone: number; due_at: string | null }): Pick<ListDTO, "milestone" | "due_at"> {
  return { milestone: Number(row.milestone) === 1, due_at: row.due_at };
}
