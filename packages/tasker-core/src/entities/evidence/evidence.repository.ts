import { chunk, notFound, type IdGenerator } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { EvidenceSectionsTable, EvidenceTable } from "./evidence.table.js";

/** Evidence rows and their sections. Stateless apart from the id generator; every method takes the executor. */
export class EvidenceRepository {
  constructor(private readonly ids: IdGenerator) {}

  /** One record by id; NOT_FOUND with a hint otherwise. */
  async byId(db: Db, id: string): Promise<EvidenceTable> {
    const row = await db.selectFrom("evidence").selectAll().where("id", "=", id.trim()).executeTakeFirst();
    if (!row) throw notFound(`Evidence ${id}`, "Use an id from get_task's `evidence` or `evidence_history` (it looks like \"evd_...\").");
    return row;
  }

  /** Every record on a task, oldest first. */
  forTask(db: Db, taskId: string): Promise<EvidenceTable[]> {
    return db.selectFrom("evidence").selectAll().where("task_id", "=", taskId).orderBy("created_at").orderBy("id").execute();
  }

  /** The sections of each record, in order. */
  async sections(db: Db, evidenceIds: readonly string[]): Promise<Map<string, EvidenceSectionsTable[]>> {
    const out = new Map<string, EvidenceSectionsTable[]>(evidenceIds.map((id) => [id, []]));
    for (const part of chunk([...evidenceIds])) {
      const rows = await db.selectFrom("evidence_sections").selectAll().where("evidence_id", "in", part).orderBy("evidence_id").orderBy("position").execute();
      for (const r of rows) out.get(r.evidence_id)!.push(r);
    }
    return out;
  }

  /** Replaces a record's sections with these, positions 0, 1, 2, ... */
  async replaceSections(db: Db, evidenceId: string, sections: readonly { kind: string; title: string | null; body: Record<string, unknown> }[]) {
    await db.deleteFrom("evidence_sections").where("evidence_id", "=", evidenceId).execute();
    for (const [position, s] of sections.entries()) {
      await db
        .insertInto("evidence_sections")
        .values({ id: this.ids.newId("evs"), evidence_id: evidenceId, position, kind: s.kind, title: s.title, body: JSON.stringify(s.body) })
        .execute();
    }
  }

  /** The number of current records per task, for tasks that have any. */
  async currentCounts(db: Db, taskIds: readonly string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const part of chunk([...taskIds])) {
      const rows = await db
        .selectFrom("evidence")
        .select(["task_id", (eb) => eb.fn.countAll<number>().as("n")])
        .where("task_id", "in", part)
        .where("status", "=", "current")
        .groupBy("task_id")
        .execute();
      for (const r of rows) out.set(r.task_id, Number(r.n));
    }
    return out;
  }
}
