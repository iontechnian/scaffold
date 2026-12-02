import { chunk, type Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { AttachmentsTable } from "./attachment.table.js";

/** Attachment lookups. Stateless; every method takes the executor and stored (stable) links. */
export class AttachmentRepository {
  /** A subject's attachments in their order. */
  async forSubject(db: Db, subject: string): Promise<AttachmentsTable[]> {
    return db.selectFrom("attachments").selectAll().where("subject", "=", subject).orderBy("position").orderBy("id").execute();
  }

  async find(db: Db, subject: string, target: string): Promise<AttachmentsTable | undefined> {
    return db.selectFrom("attachments").selectAll().where("subject", "=", subject).where("target", "=", target).executeTakeFirst();
  }

  /** The position after the subject's last attachment (sparse steps of 1024). */
  async nextPosition(db: Db, subject: string): Promise<number> {
    const row = await db.selectFrom("attachments").select((eb) => eb.fn.max<number>("position").as("max")).where("subject", "=", subject).executeTakeFirst();
    return row?.max == null ? 1024 : Number(row.max) + 1024;
  }

  /** How many attachments each subject has; subjects without any are left out. One query per 500. */
  async counts(db: PlatformDb<any>, subjects: readonly string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const part of chunk([...new Set(subjects)])) {
      const rows = await (db as Db)
        .selectFrom("attachments")
        .select(["subject", (eb) => eb.fn.countAll<number>().as("n")])
        .where("subject", "in", part)
        .groupBy("subject")
        .execute();
      for (const r of rows) out.set(r.subject, Number(r.n));
    }
    return out;
  }
}
