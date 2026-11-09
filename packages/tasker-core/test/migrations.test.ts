import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TaskerService } from "../src/index.js";
import { adminQuery, freshDatabase, testDialect } from "./db.js";

// TASKER-24: another schema in the same Postgres database that already holds tasker's
// tables (a leftover test schema, or a second tasker instance) must not stop a fresh
// schema from migrating.
describe.runIf(testDialect === "postgres")("postgres migrations with other schemas present", () => {
  const decoy = `decoy_${process.pid}`;

  beforeAll(async () => {
    await adminQuery(`create schema "${decoy}"`);
    await adminQuery(`create table "${decoy}".tasker_migrations (name varchar(255) primary key, timestamp varchar(255) not null)`);
    await adminQuery(`create table "${decoy}".tasker_migrations_lock (id varchar(255) primary key, is_locked integer not null default 0)`);
  });

  afterAll(async () => {
    await adminQuery(`drop schema if exists "${decoy}" cascade`);
  });

  it("migrates a fresh schema even when another schema has the migration tables", async () => {
    const fresh = await freshDatabase();
    try {
      const svc = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
      try {
        const space = await svc.createSpace({ name: "Website", key: "WEB" });
        expect(space.key).toBe("WEB");
      } finally {
        await svc.close();
      }
    } finally {
      await fresh.drop();
    }
  });

  it("opens the same schema twice without re-running migrations", async () => {
    const fresh = await freshDatabase();
    try {
      for (let i = 0; i < 2; i++) {
        const svc = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
        await svc.close();
      }
    } finally {
      await fresh.drop();
    }
  });
});
