import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid } from "../../shared/errors.js";
import type { IdGenerator } from "../../shared/ids.js";
import { parseJson } from "../../shared/json.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { describeChanges } from "../activity/describe-changes.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { FieldDTO } from "./custom-field.dto.js";
import { fieldDto } from "./custom-field.mapper.js";
import type { CustomFieldRepository } from "./custom-field.repository.js";
import type { CreateFieldInput, ListFieldsInput, UpdateFieldInput } from "./custom-field.shapes.js";
import type { CustomFieldsTable } from "./custom-field.table.js";
import { cleanOptions } from "./field-value.js";

/**
 * Custom fields (TASKER-14): typed per-space fields. Values live in task_field_values as normalised
 * text so equality filters work identically on every dialect.
 */
export class CustomFieldService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly fields: CustomFieldRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async listFields(input: ListFieldsInput): Promise<FieldDTO[]> {
    const space = await this.spaces.resolve(this.db, input.space);
    return (await this.fields.forSpace(this.db, space.id, !!input.include_archived)).map((f) => fieldDto(f, space.key));
  }

  async createField(input: CreateFieldInput): Promise<FieldDTO> {
    const name = input.name.trim();
    if (!name) throw invalid("Field name is empty.", 'Pass a short name such as "Effort".');
    const type = input.type;
    let options: string[] | null = null;
    if (type === "select") {
      if (!input.options?.length) throw invalid(`Select field "${name}" needs options.`, 'Pass `options`, e.g. ["Low", "Medium", "High"].');
      options = cleanOptions(input.options);
    } else if (input.options !== undefined) {
      throw invalid(`Only select fields take options; "${name}" is a ${type} field.`, 'Drop `options`, or use type "select".');
    }
    const created = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      await this.fields.assertNameFree(trx, space, name);
      const max = await trx.selectFrom("custom_fields").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
      const ts = this.clock.now();
      const row: CustomFieldsTable = {
        id: this.ids.newId("fld"),
        space_id: space.id,
        name,
        type,
        options: options ? JSON.stringify(options) : null,
        description: input.description?.trim() || null,
        position: Number(max?.p ?? -1) + 1,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
      };
      await trx.insertInto("custom_fields").values(row).execute();
      await this.activity.log(trx, {
        space_id: space.id,
        action: "field_created",
        summary: `${this.scope.who} created ${type} field "${name}" in ${space.key}${options ? ` (options: ${options.join(", ")})` : ""}`,
      });
      return { row, key: space.key };
    });
    return fieldDto(created.row, created.key);
  }

  async updateField(input: UpdateFieldInput): Promise<FieldDTO> {
    const result = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const field = await this.fields.resolve(trx, space, input.field);
      const patch: Partial<CustomFieldsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};

      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw invalid("Field name is empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        if (name !== field.name) {
          if (name.toLowerCase() !== field.name.toLowerCase()) await this.fields.assertNameFree(trx, space, name);
          patch.name = name;
          changes.name = [field.name, name];
        }
      }
      if (input.options !== undefined) {
        if (field.type !== "select") {
          throw invalid(`Only select fields have options; "${field.name}" is a ${field.type} field.`, "Drop `options`. A field's type can't be changed.");
        }
        if (!input.options.length) throw invalid(`Select field "${field.name}" needs at least one option.`, "Archive the field instead if it's no longer used.");
        const next = cleanOptions(input.options);
        const prev = parseJson<string[]>(field.options) ?? [];
        const renames: [string, string][] = [];
        const removed: string[] = [];
        for (const old of prev) {
          const match = next.find((o) => o.toLowerCase() === old.toLowerCase());
          if (!match) removed.push(old);
          else if (match !== old) renames.push([old, match]);
        }
        if (removed.length) {
          const used = await trx
            .selectFrom("task_field_values as fv")
            .innerJoin("tasks as t", "t.id", "fv.task_id")
            .select(["fv.value", "t.number"])
            .where("fv.field_id", "=", field.id)
            .where("fv.value", "in", removed)
            .orderBy("t.number")
            .execute();
          if (used.length) {
            const refs = used.map((u) => `${space.key}-${u.number}`);
            const values = [...new Set(used.map((u) => `"${u.value}"`))];
            throw invalid(
              `Can't remove option${values.length === 1 ? "" : "s"} ${values.join(", ")} from "${field.name}": ${used.length} task${used.length === 1 ? " uses" : "s use"} ${values.length === 1 ? "it" : "them"}.`,
              `Set those tasks to another value (or null) with update_task first: ${refs.slice(0, 20).join(", ")}${refs.length > 20 ? ", ..." : ""}. To rename an option in place, change only its case.`,
            );
          }
        }
        for (const [from, to] of renames) {
          await trx.updateTable("task_field_values").set({ value: to }).where("field_id", "=", field.id).where("value", "=", from).execute();
        }
        if (JSON.stringify(prev) !== JSON.stringify(next)) {
          patch.options = JSON.stringify(next);
          changes.options = [prev, next];
        }
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== field.description) {
          patch.description = desc;
          changes.description = [field.description, desc];
        }
      }
      if (input.position !== undefined && input.position !== field.position) {
        patch.position = input.position;
        changes.position = [field.position, input.position];
      }
      if (input.archived !== undefined && input.archived !== (field.archived_at !== null)) {
        patch.archived_at = input.archived ? this.clock.now() : null;
        changes.archived = [field.archived_at !== null, input.archived];
      }

      if (Object.keys(changes).length) {
        await trx.updateTable("custom_fields").set({ ...patch, updated_at: this.clock.now() }).where("id", "=", field.id).execute();
        await this.activity.log(trx, {
          space_id: space.id,
          action: "field_updated",
          summary: `${this.scope.who} updated field "${field.name}" in ${space.key}: ${describeChanges(changes)}`,
          changes,
        });
      }
      return { id: field.id, key: space.key };
    });
    const row = await this.db.selectFrom("custom_fields").selectAll().where("id", "=", result.id).executeTakeFirstOrThrow();
    return fieldDto(row, result.key);
  }
}
