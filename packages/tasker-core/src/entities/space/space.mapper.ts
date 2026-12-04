import type { Db } from "../../shared/db.js";
import { CLOSED_CATEGORIES, type StatusCategory } from "../status/status-category.js";
import type { StatusDTO } from "../status/status.dto.js";
import type { StatusRepository } from "../status/status.repository.js";
import { milestoneFields } from "../list/list.repository.js";
import type { SpaceDtoPart } from "./space-extensions.js";
import type { SpaceDTO } from "./space.dto.js";
import type { SpacesTable } from "./space.table.js";

/** Builds a SpaceDTO: the space, its statuses and lists with open-task counts, plus registered parts. */
export class SpaceMapper {
  constructor(
    private readonly statuses: StatusRepository,
    private readonly parts: SpaceDtoPart[],
  ) {}

  async toDto(db: Db, s: SpacesTable): Promise<SpaceDTO> {
    const statuses = await this.statuses.forSpace(db, s.id);
    const lists = await db.selectFrom("lists").selectAll().where("space_id", "=", s.id).where("archived_at", "is", null).orderBy("position").execute();
    const open = await db
      .selectFrom("tasks as t")
      .innerJoin("statuses as st", "st.id", "t.status_id")
      .select(["t.list_id", (eb) => eb.fn.countAll().as("n")])
      .where("t.space_id", "=", s.id)
      .where("t.archived_at", "is", null)
      .where("st.category", "not in", [...CLOSED_CATEGORIES])
      .groupBy("t.list_id")
      .execute();
    const dto = {
      id: s.id,
      key: s.key,
      name: s.name,
      description: s.description,
      ...(s.archived_at ? { archived: true } : {}),
      statuses: statuses.map((st): StatusDTO => ({ id: st.id, name: st.name, category: st.category as StatusCategory, color: st.color, position: st.position, description: st.description })),
      lists: lists.map((l) => ({
        id: l.id,
        space: s.key,
        name: l.name,
        description: l.description,
        open_tasks: Number(open.find((o) => o.list_id === l.id)?.n ?? 0),
        ...milestoneFields(l),
      })),
    } as SpaceDTO;
    for (const p of this.parts) Object.assign(dto, await p.part(db, s, dto));
    return dto;
  }
}
