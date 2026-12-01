import type { Db } from "../../shared/db.js";
import { invalid, notFound, TaskerError } from "@scaffold/platform-core";
import type { SpacesTable } from "../space/space.table.js";
import { fieldsHint } from "./custom-field.mapper.js";
import type { CustomFieldsTable } from "./custom-field.table.js";
import { fieldValueOut, normalizeFieldValue } from "./field-value.js";

export class CustomFieldRepository {
  forSpace(db: Db, spaceId: string, includeArchived = false): Promise<CustomFieldsTable[]> {
    let q = db.selectFrom("custom_fields").selectAll().where("space_id", "=", spaceId);
    if (!includeArchived) q = q.where("archived_at", "is", null);
    return q.orderBy("position").orderBy("id").execute();
  }

  async assertNameFree(db: Db, space: SpacesTable, name: string) {
    const dup = await db
      .selectFrom("custom_fields")
      .select(["id", "name", "archived_at"])
      .where("space_id", "=", space.id)
      .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()))
      .executeTakeFirst();
    if (dup) {
      throw new TaskerError(
        "CONFLICT",
        `Field "${dup.name}" already exists in ${space.key}${dup.archived_at ? " (archived)" : ""}.`,
        dup.archived_at
          ? `Restore it with update_field (field: "${dup.name}", archived: false), or pick another name.`
          : `Pick another name, or use the existing field (${dup.id}).`,
      );
    }
  }

  /** By id or case-insensitive name within a space (archived ones included). */
  async resolve(db: Db, space: SpacesTable, ref: string): Promise<CustomFieldsTable> {
    const r = ref.trim();
    const all = await this.forSpace(db, space.id, true);
    const found = all.find((f) => f.id === r) ?? all.find((f) => f.name.toLowerCase() === r.toLowerCase());
    if (found) return found;
    throw notFound(`Field "${r}" in ${space.key}`, fieldsHint(all, space.key));
  }

  /**
   * Validate and store custom field values for one task. Returns activity `changes` for the values
   * that actually changed. `null` (or an empty text value) clears a value.
   */
  async writeValues(db: Db, space: SpacesTable, taskId: string, input: Record<string, string | number | null>) {
    const changes: Record<string, [unknown, unknown]> = {};
    const entries = Object.entries(input);
    if (!entries.length) return changes;
    const all = await this.forSpace(db, space.id, true);
    const current = new Map(
      (await db.selectFrom("task_field_values").select(["field_id", "value"]).where("task_id", "=", taskId).execute()).map((v) => [v.field_id, v.value]),
    );
    for (const [name, raw] of entries) {
      const key = name.trim();
      const field = all.find((f) => f.id === key) ?? all.find((f) => f.name.toLowerCase() === key.toLowerCase());
      if (!field) throw invalid(`Unknown field "${name}" in ${space.key}.`, fieldsHint(all, space.key));
      if (field.archived_at) {
        throw invalid(`Field "${field.name}" in ${space.key} is archived.`, `Restore it with update_field (archived: false) first. ${fieldsHint(all, space.key)}`);
      }
      const next = raw === null ? null : normalizeFieldValue(field, raw);
      const prev = current.get(field.id) ?? null;
      if (prev === next) continue;
      if (prev !== null) await db.deleteFrom("task_field_values").where("task_id", "=", taskId).where("field_id", "=", field.id).execute();
      if (next !== null) {
        await db.insertInto("task_field_values").values({ task_id: taskId, field_id: field.id, value: next }).execute();
        current.set(field.id, next);
      } else current.delete(field.id);
      changes[`field ${field.name}`] = [prev === null ? null : fieldValueOut(field.type, prev), next === null ? null : fieldValueOut(field.type, next)];
    }
    return changes;
  }

  /**
   * Turn a query_tasks `fields` filter into one group per requested name: a task must match every
   * group, and within a group any (field id, normalised value) pair. Without `space`, a name matches
   * the field of that name in every space.
   */
  async filterGroups(db: Db, space: SpacesTable | null, filter: Record<string, string | number | (string | number)[]>) {
    const groups: { field_id: string; values: string[] }[][] = [];
    const entries = Object.entries(filter);
    if (!entries.length) return groups;
    let q = db.selectFrom("custom_fields").selectAll();
    if (space) q = q.where("space_id", "=", space.id);
    const all = await q.orderBy("position").orderBy("id").execute();
    for (const [name, raw] of entries) {
      const key = name.trim();
      const matches = all.filter((f) => f.id === key || f.name.toLowerCase() === key.toLowerCase());
      const live = matches.filter((f) => !f.archived_at);
      if (!live.length) {
        if (matches.length) throw invalid(`Field "${matches[0]!.name}" is archived.`, "Restore it with update_field (archived: false) to filter on it.");
        const hint = space
          ? fieldsHint(all, space.key)
          : `Known fields: ${[...new Set(all.filter((f) => !f.archived_at).map((f) => f.name))].join(", ") || "none"}. Pass \`space\` to see one space's fields with their types, or define one with create_field.`;
        throw invalid(`Unknown field "${name}"${space ? ` in ${space.key}` : ""}.`, hint);
      }
      const rawValues = Array.isArray(raw) ? raw : [raw];
      const group: { field_id: string; values: string[] }[] = [];
      let firstError: unknown = null;
      for (const f of live) {
        try {
          const values = [...new Set(rawValues.map((v) => normalizeFieldValue(f, v)).filter((v): v is string => v !== null))];
          if (values.length) group.push({ field_id: f.id, values });
        } catch (e) {
          firstError ??= e;
        }
      }
      if (!group.length) {
        if (firstError) throw firstError;
        throw invalid(`Empty filter value for field "${name}".`, "Pass a value, or an array of values to match any of.");
      }
      groups.push(group);
    }
    return groups;
  }
}
