import type { Db } from "../../shared/db.js";
import { CONNECTION_ID } from "./connection-token.js";
import type { GitHubConnectionTable } from "./connection.table.js";

/** The connection row. Stateless; every method takes the executor. */
export class ConnectionRepository {
  get(db: Db): Promise<GitHubConnectionTable | undefined> {
    return db.selectFrom("github_connection").selectAll().where("id", "=", CONNECTION_ID).executeTakeFirst();
  }

  /** Stores the row, replacing an earlier connection (an insert or update on the one id, both dialects). */
  async put(db: Db, row: Omit<GitHubConnectionTable, "id">): Promise<void> {
    await db
      .insertInto("github_connection")
      .values({ id: CONNECTION_ID, ...row })
      .onConflict((oc) => oc.column("id").doUpdateSet(row))
      .execute();
  }

  /** Deletes the row; true when there was one. */
  async delete(db: Db): Promise<boolean> {
    const res = await db.deleteFrom("github_connection").where("id", "=", CONNECTION_ID).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }
}
