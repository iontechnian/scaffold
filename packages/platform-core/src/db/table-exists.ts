import type { Kysely } from "kysely";

/** Whether `name` is a table in the database's working schema (the current schema on Postgres). */
export async function tableExists(db: Kysely<any>, name: string): Promise<boolean> {
  const tables = await db.introspection.getTables();
  return tables.some((t) => t.name === name);
}
