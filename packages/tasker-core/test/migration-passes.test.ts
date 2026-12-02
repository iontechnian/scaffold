// How one pass of the composed migrator behaves (decisions.md D25, D29): what a migration may do
// inside its pass, that a failing pass (or a failing commit) leaves nothing behind, that a pass with nothing pending
// takes no lock, and that the concurrency retry rests on a fresh read of the applied names. Runs on
// SQLite (a file, so a second connection can share it) and on Postgres (one schema per test).
import { sql, type Kysely, type KyselyPlugin } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabase, migrateToLatest, platformMigrations, resolveDatabaseUrl, ScaffoldError, type MigrationSource } from "@scaffold/platform-core";
import { migrations as taskerMigrations } from "../src/db/migrations/index.js";
import { sharedTestDatabase, testDialect } from "./db.js";

type Migration = MigrationSource["migrations"][string];

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const table = (name: string): Migration => ({
  up: (d) => d.schema.createTable(name).addColumn("id", "text", (c) => c.primaryKey()).execute(),
});
const taskerOnly: MigrationSource[] = [
  { name: "platform", migrations: platformMigrations },
  { name: "tasker", migrations: taskerMigrations },
];
/** What `taskerOnly` records: the historical pass and the platform's own migrations. */
const baseNames = [...Object.keys(taskerMigrations), ...Object.keys(platformMigrations)];
const notes: MigrationSource = { name: "notes", migrations: { "notes/0001_notes": table("notes") } };
const pins: MigrationSource = { name: "pins", migrations: { "pins/0001_pins": table("pins") } };

async function database(): Promise<string> {
  const shared = await sharedTestDatabase();
  cleanups.push(shared.drop);
  return shared.url;
}

async function connect(url: string, plugin?: KyselyPlugin): Promise<Kysely<any>> {
  const db = await createDatabase<any>(resolveDatabaseUrl(url));
  cleanups.push(() => db.destroy());
  return plugin ? db.withPlugin(plugin) : db;
}

async function applied(db: Kysely<any>): Promise<string[]> {
  return (await db.selectFrom("tasker_migrations").select("name").execute()).map((r) => r.name as string).sort();
}

async function hasTable(db: Kysely<any>, name: string): Promise<boolean> {
  return (await db.introspection.getTables()).some((t) => t.name === name);
}

/** Calls `onQuery` with the result of every query that mentions Kysely's lock table, before returning it. */
function onLockTableQuery(onQuery: () => Promise<void> | void): KyselyPlugin {
  const touching = new WeakSet<object>();
  return {
    transformQuery({ node, queryId }) {
      if (JSON.stringify(node).includes('"tasker_migrations_lock"')) touching.add(queryId);
      return node;
    },
    async transformResult({ queryId, result }) {
      if (touching.has(queryId)) await onQuery();
      return result;
    },
  };
}

async function failure(promise: Promise<unknown>): Promise<ScaffoldError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ScaffoldError);
  return err as ScaffoldError;
}

describe("a migration inside its pass (D29)", () => {
  it("can't open a transaction of its own; the pass fails and is rolled back", async () => {
    const db = await connect(await database());
    await migrateToLatest(db, taskerOnly);
    const nested: MigrationSource = {
      name: "notes",
      migrations: {
        "notes/0001_notes": table("notes"),
        "notes/0002_nested": { up: (d) => d.transaction().execute(async () => {}) },
      },
    };
    const err = await failure(migrateToLatest(db, [...taskerOnly, nested]));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toContain("notes/0002_nested");
    expect(await hasTable(db, "notes")).toBe(false);
    expect(await applied(db)).toEqual([...baseNames].sort());
  });

  it.runIf(testDialect === "sqlite")("on SQLite, can't turn foreign keys off, so dropping a referenced table cascades", async () => {
    const db = await connect(await database());
    let foreignKeys: unknown;
    const rebuild: MigrationSource = {
      name: "fk",
      migrations: {
        "fk/0001_tables": {
          async up(d) {
            await table("parent").up(d);
            await d.schema
              .createTable("child")
              .addColumn("id", "text", (c) => c.primaryKey())
              .addColumn("parent_id", "text", (c) => c.references("parent.id").onDelete("cascade"))
              .execute();
            await d.insertInto("parent").values({ id: "p1" }).execute();
            await d.insertInto("child").values({ id: "c1", parent_id: "p1" }).execute();
          },
        },
        "fk/0002_rebuild": {
          async up(d) {
            await sql`pragma foreign_keys = off`.execute(d);
            foreignKeys = (await sql<{ foreign_keys: number }>`pragma foreign_keys`.execute(d)).rows[0]?.foreign_keys;
            await d.schema.dropTable("parent").execute();
          },
        },
      },
    };
    await migrateToLatest(db, [...taskerOnly, rebuild]);
    expect(foreignKeys).toBe(1); // the pragma was ignored inside the pass's transaction
    expect(await db.selectFrom("child").selectAll().execute()).toEqual([]); // and the drop cascaded
  });
});

describe("a failing pass (D29)", () => {
  it("keeps nothing of that pass, keeps earlier passes, and runs in full once fixed", async () => {
    const url = await database();
    const db = await connect(url);
    const broken: MigrationSource = {
      name: "notes",
      migrations: {
        "notes/0001_notes": table("notes"),
        "notes/0002_broken": { up: () => Promise.reject(new Error("boom")) },
      },
    };
    const err = await failure(migrateToLatest(db, [...taskerOnly, broken]));
    expect(err.message).toContain("notes/0002_broken");
    expect(err.message).toContain("boom");
    expect(await hasTable(db, "notes")).toBe(false);
    expect(await applied(db)).toEqual([...baseNames].sort()); // the historical and platform passes stay

    // The lock was released: another connection can migrate, and the fixed pass runs from its start.
    const fixed: MigrationSource = { name: "notes", migrations: { "notes/0001_notes": table("notes"), "notes/0002_broken": table("more_notes") } };
    await migrateToLatest(await connect(url), [...taskerOnly, fixed]);
    expect(await applied(db)).toEqual([...baseNames, "notes/0001_notes", "notes/0002_broken"].sort());
    expect(await hasTable(db, "notes")).toBe(true);
  });
});

/** Every migration succeeds, and the commit fails: a deferred foreign key is only checked at COMMIT. */
const dangling: MigrationSource = {
  name: "notes",
  migrations: {
    "notes/0001_dangling": {
      up: async (d) => {
        await sql`create table note_parents (id text primary key)`.execute(d);
        await sql`create table note_children (id text, parent_id text references note_parents (id) deferrable initially deferred)`.execute(d);
        await sql`insert into note_children (id, parent_id) values ('c', 'missing')`.execute(d);
      },
    },
  },
};

/** A plugin that calls `check` with each query's JSON before it runs; `check` may throw to fail it. */
function onQuery(check: (node: string) => void): KyselyPlugin {
  return {
    transformQuery({ node }) {
      // Postgres's advisory lock id is a BigInt, which JSON.stringify refuses on its own.
      check(JSON.stringify(node, (_, value: unknown) => (typeof value === "bigint" ? value.toString() : value)));
      return node;
    },
    async transformResult({ result }) {
      return result;
    },
  };
}

describe("a pass whose commit fails (D29)", () => {
  it("fails, keeps nothing of the pass, and leaves the connection usable", async () => {
    const url = await database();
    const db = await connect(url);
    await migrateToLatest(db, taskerOnly);
    // A deferred foreign key is only checked at COMMIT, so every migration succeeds and the commit
    // fails. On SQLite that commit is the lock's release, and the failed COMMIT leaves the
    // transaction open; the pass's names must not then be read back as applied and the pass skipped.
    const err = await failure(migrateToLatest(db, [...taskerOnly, dangling]));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toMatch(/foreign key/i);
    expect(await applied(db)).toEqual([...baseNames].sort());
    expect(await hasTable(db, "note_children")).toBe(false);
    await db.transaction().execute(async (trx) => {
      await sql`select 1`.execute(trx); // nothing left open on the connection
    });
    expect(await applied(await connect(url))).toEqual([...baseNames].sort());
  });

  it.runIf(testDialect === "sqlite")("on SQLite, rolls back once more when the rollback after the failed commit fails too", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly);
    // The lock's release rolls back after the failed COMMIT; failing that first rollback leaves the
    // handle inside the pass's transaction when the pass's error reaches migrateToLatest.
    let rollbacks = 0;
    const db = await connect(
      url,
      onQuery((node) => {
        if (node.includes('"rollback"') && rollbacks++ === 0) throw new Error("rollback failed (simulated)");
      }),
    );
    const err = await failure(migrateToLatest(db, [...taskerOnly, dangling]));
    expect(rollbacks).toBe(2);
    expect(err.message).toMatch(/foreign key/i);
    expect(err.details).not.toHaveProperty("handle_open");
    expect(await applied(db)).toEqual([...baseNames].sort());
    await db.transaction().execute(async (trx) => {
      await sql`select 1`.execute(trx); // nothing left open on the connection
    });
  });
});

describe("a pass whose commit fails and whose applied names can't be read back", () => {
  it("says the outcome is unknown only when it is: on SQLite the lock saw the rollback, on Postgres it can't tell", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly);
    // The migration finishes, the COMMIT fails on the deferred foreign key, and every read of the
    // applied names after it fails, as on a connection lost around the commit.
    let migrated = false;
    const db = await connect(
      url,
      onQuery((node) => {
        if (node.includes("insert into note_children")) migrated = true;
        else if (migrated && node.includes('"SelectQueryNode"') && node.includes('"tasker_migrations"')) {
          throw new Error("read failed (simulated)");
        }
      }),
    );
    const err = await failure(migrateToLatest(db, [...taskerOnly, dangling]));
    expect(migrated).toBe(true);
    expect(err.message).toMatch(/foreign key/i);
    expect(err.message).not.toContain("read failed");
    if (testDialect === "sqlite") {
      // The lock's release rolled the pass back after the failed COMMIT, and recorded that.
      expect(err.hint).toContain("Nothing of the failing pass was kept");
      expect(err.details).not.toHaveProperty("outcome_unknown");
    } else {
      // A failed COMMIT on Postgres can't be told apart from a connection lost during it.
      expect(err.hint).toMatch(/unknown/);
      expect(err.details).toMatchObject({ outcome_unknown: true });
    }
    expect(await applied(await connect(url))).toEqual([...baseNames].sort());
  });
});

describe("a pass with nothing pending", () => {
  it("runs no Migrator, so it takes no lock", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), [...taskerOnly, notes]);
    let lockTableQueries = 0;
    await migrateToLatest(await connect(url, onLockTableQuery(() => void lockTableQueries++)), [...taskerOnly, notes]);
    expect(lockTableQueries).toBe(0);
  });

  it.runIf(testDialect === "sqlite")("on SQLite, starts while another connection holds the write lock", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), [...taskerOnly, notes]);
    const writer = await connect(url);
    await writer.connection().execute(async (c) => {
      await sql`begin immediate`.execute(c);
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("waited for the write lock")), 3000);
        });
        try {
          await Promise.race([migrateToLatest(await connect(url), [...taskerOnly, notes]), timeout]);
        } finally {
          clearTimeout(timer);
        }
      } finally {
        await sql`rollback`.execute(c);
      }
    });
  });
});

describe("the concurrency retry", () => {
  it("rests on a fresh read of the applied names, not on Kysely's error text", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly);
    // B has read the applied names for its notes pass. Before it takes the lock, A migrates notes and
    // pins, and B's pass then fails with an error that is not Kysely's "missing migration" text.
    let interrupted = false;
    const b = await connect(
      url,
      onLockTableQuery(async () => {
        if (interrupted) return;
        interrupted = true;
        await migrateToLatest(await connect(url), [...taskerOnly, notes, pins]);
        throw new Error("connection reset (simulated)");
      }),
    );
    await migrateToLatest(b, [...taskerOnly, notes, pins]);
    expect(interrupted).toBe(true);
    expect(await applied(b)).toEqual([...baseNames, "notes/0001_notes", "pins/0001_pins"].sort());
  });

  it("surfaces the error when the fresh read finds nothing new", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly);
    const b = await connect(
      url,
      onLockTableQuery(() => {
        throw new Error("connection reset (simulated)");
      }),
    );
    const err = await failure(migrateToLatest(b, [...taskerOnly, notes]));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toContain("connection reset (simulated)");
    expect(await applied(await connect(url))).toEqual([...baseNames].sort());
  });

  it("surfaces the pass's error, not the fresh read's, when that read fails too; no migration ran, so nothing was kept", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly);
    // The pass fails; then the read of the applied names after it fails as well, as on a lost connection.
    let passFailed = false;
    const b = await connect(
      url,
      onQuery((node) => {
        if (passFailed && node.includes('"tasker_migrations"')) throw new Error("read failed (simulated)");
        if (node.includes('"tasker_migrations_lock"')) {
          passFailed = true;
          throw new Error("connection reset (simulated)");
        }
      }),
    );
    const err = await failure(migrateToLatest(b, [...taskerOnly, notes]));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toContain("connection reset (simulated)");
    expect(err.message).not.toContain("read failed");
    // The pass failed before any of its migrations finished, so it had nothing to commit.
    expect(err.hint).toContain("Nothing of the failing pass was kept");
    expect(err.details).not.toHaveProperty("outcome_unknown");
    expect(await applied(await connect(url))).toEqual([...baseNames].sort());
  });
});
