import type { Db } from "../../shared/db.js";
import type { IdGenerator } from "@scaffold/platform-core";
import type { ChecklistItemDTO } from "./checklist.dto.js";
import type { ChecklistItemsTable } from "./checklist.table.js";

export class ChecklistRepository {
  constructor(private readonly ids: IdGenerator) {}

  rows(db: Db, taskId: string): Promise<ChecklistItemsTable[]> {
    return db.selectFrom("checklist_items").selectAll().where("task_id", "=", taskId).orderBy("position").orderBy("id").execute();
  }

  async items(db: Db, taskId: string): Promise<ChecklistItemDTO[]> {
    return (await this.rows(db, taskId)).map((r, i) => ({
      id: r.id,
      index: i + 1,
      text: r.text,
      checked: Number(r.checked) === 1,
      checked_by: r.checked_by,
      checked_at: r.checked_at,
    }));
  }

  async insert(db: Db, taskId: string, texts: string[], startPosition: number, ts: string, createdBy: string) {
    const rows = texts.map((t) => t.trim()).filter(Boolean);
    for (const [i, text] of rows.entries()) {
      await db
        .insertInto("checklist_items")
        .values({
          id: this.ids.newId("chk"),
          task_id: taskId,
          text,
          position: startPosition + i,
          checked: 0,
          checked_by: null,
          checked_at: null,
          created_by: createdBy,
          created_at: ts,
          updated_at: ts,
        })
        .execute();
    }
  }
}
