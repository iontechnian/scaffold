import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { TaskerError } from "../../shared/errors.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { ListDTO } from "./list.dto.js";
import type { CreateListInput } from "./list.shapes.js";

export class ListService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async createList(input: CreateListInput): Promise<ListDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const dup = await trx
        .selectFrom("lists")
        .select("id")
        .where("space_id", "=", space.id)
        .where((eb) => eb(eb.fn("lower", ["name"]), "=", input.name.trim().toLowerCase()))
        .executeTakeFirst();
      if (dup) throw new TaskerError("CONFLICT", `List "${input.name}" already exists in ${space.key}.`, `Its id is ${dup.id}.`);
      const max = await trx.selectFrom("lists").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
      const ts = this.clock.now();
      const id = this.ids.newId("lst");
      await trx
        .insertInto("lists")
        .values({ id, space_id: space.id, name: input.name.trim(), description: input.description ?? null, position: Number(max?.p ?? -1) + 1, created_at: ts, updated_at: ts, archived_at: null })
        .execute();
      await this.activity.log(trx, { space_id: space.id, action: "list_created", summary: `${this.scope.who} created list "${input.name}" in ${space.key}` });
      return id;
    });
    const row = await this.db
      .selectFrom("lists as l")
      .innerJoin("spaces as s", "s.id", "l.space_id")
      .select(["l.id", "l.name", "l.description", "s.key"])
      .where("l.id", "=", id)
      .executeTakeFirstOrThrow();
    return { id: row.id, space: row.key, name: row.name, description: row.description, open_tasks: 0 };
  }
}
