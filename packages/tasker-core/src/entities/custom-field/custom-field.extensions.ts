import { chunk } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { SpaceDtoPart } from "../space/space-extensions.js";
import type { SpacesTable } from "../space/space.table.js";
import type { TaskCreateHook, TaskQueryExtension, TaskSummaryEnricher, TaskUpdateHook } from "../task/task-extensions.js";
import type { TaskSummary } from "../task/task.dto.js";
import { fieldDto } from "./custom-field.mapper.js";
import type { CustomFieldRepository } from "./custom-field.repository.js";
import type { FieldValue } from "./field-type.js";
import { fieldValueOut } from "./field-value.js";

/** Task summaries (and get_task) get `fields: {name: value}` when the task has values. */
export class FieldValuesSummary implements TaskSummaryEnricher {
  async summaries(db: Db, taskIds: string[]) {
    const fieldValues = new Map<string, Record<string, FieldValue>>();
    for (const part of chunk(taskIds)) {
      const values = await db
        .selectFrom("task_field_values as fv")
        .innerJoin("custom_fields as f", "f.id", "fv.field_id")
        .select(["fv.task_id", "fv.value", "f.name", "f.type"])
        .where("fv.task_id", "in", part)
        .where("f.archived_at", "is", null)
        .orderBy("f.position")
        .orderBy("f.id")
        .execute();
      for (const v of values) fieldValues.set(v.task_id, { ...fieldValues.get(v.task_id), [v.name]: fieldValueOut(v.type, v.value) });
    }
    const out = new Map<string, Partial<TaskSummary>>();
    for (const [id, fields] of fieldValues) out.set(id, { fields });
    return out;
  }
}

/** create_tasks and update_task accept `fields`. */
export class FieldValuesOnWrite implements TaskCreateHook, TaskUpdateHook {
  constructor(private readonly fields: CustomFieldRepository) {}

  onCreate: TaskCreateHook["onCreate"] = async (db, { space, taskId, node }) => {
    if (node.fields) await this.fields.writeValues(db, space, taskId, node.fields);
  };

  onUpdate: TaskUpdateHook["onUpdate"] = async (db, { space, row, input }) => (input.fields ? this.fields.writeValues(db, space, row.id, input.fields) : {});
}

/** query_tasks `fields`: equality or any-of per field, ANDed across fields. */
export class FieldValuesFilter implements TaskQueryExtension {
  constructor(private readonly fields: CustomFieldRepository) {}

  filter: NonNullable<TaskQueryExtension["filter"]> = async (db, q, input, space) => {
    for (const group of input.fields ? await this.fields.filterGroups(db, space, input.fields) : []) {
      q = q.where((eb) =>
        eb.exists(
          eb
            .selectFrom("task_field_values as fv")
            .select("fv.task_id")
            .whereRef("fv.task_id", "=", "t.id")
            .where((e) => e.or(group.map((g) => e.and([e("fv.field_id", "=", g.field_id), e("fv.value", "in", g.values)])))),
        ),
      );
    }
    return q;
  };
}

/** SpaceDTO.fields: the space's non-archived field definitions. */
export class SpaceFieldsPart implements SpaceDtoPart {
  constructor(private readonly fields: CustomFieldRepository) {}

  async part(db: Db, space: SpacesTable) {
    return { fields: (await this.fields.forSpace(db, space.id)).map((f) => fieldDto(f, space.key)) };
  }
}
