// PLAT-3: Tasker runs as a module through platform-core's Scaffold. `allModules` mirrors the
// server's composition (scaffold-server/src/modules.ts, which has its own test since PLAT-7); these
// tests stay here because they need Tasker's internal migration registry (decisions.md D30).
import { sql, type Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabase, migrateToLatest as migrateSources, platformMigrations, resolveDatabaseUrl, Scaffold, ScaffoldError, type ScaffoldModule } from "@scaffold/platform-core";
import { migrateToLatest, taskerModule, TaskerService } from "../src/index.js";
import { migrations as releaseMigrations } from "../src/db/migrations/index.js";
import { sharedTestDatabase, testDatabaseUrl } from "./db.js";

const allModules = [taskerModule] as const;
/** What migrating with Tasker leaves recorded: its historical migrations plus the platform's. */
const currentMigrations = [...Object.keys(releaseMigrations), ...Object.keys(platformMigrations)];
const actor = { id: "elly", kind: "human" as const };

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function sharedDatabase(): Promise<string> {
  const shared = await sharedTestDatabase();
  cleanups.push(shared.drop);
  return shared.url;
}

/**
 * Builds the database the current release (before PLAT-3) leaves behind: Tasker's migrations run
 * by Kysely's Migrator exactly as the old tasker-core `migrate.ts` configured it, then some rows
 * written the way the release stores them. Built here rather than committed as a binary so it works
 * on both dialects and stays readable (decisions.md D24).
 */
async function releaseFixture(url: string): Promise<void> {
  const db: Kysely<any> = await createDatabase<any>(resolveDatabaseUrl(url));
  try {
    const migrator = new Migrator({
      db,
      provider: { getMigrations: async () => releaseMigrations },
      migrationTableName: "tasker_migrations",
      migrationLockTableName: "tasker_migrations_lock",
      allowUnorderedMigrations: true,
    });
    const { error } = await migrator.migrateToLatest();
    if (error) throw error;
    const ts = "2026-11-30T12:00:00.000Z";
    await db.insertInto("actors").values({ id: "elly", kind: "human", display_name: null, created_at: ts, last_seen_at: ts }).execute();
    await db.insertInto("spaces").values({ id: "spc_fixture", key: "OLD", name: "Old space", description: null, next_task_number: 2, created_at: ts, updated_at: ts, archived_at: null }).execute();
    await db.insertInto("statuses").values({ id: "sts_fixture", space_id: "spc_fixture", name: "To Do", category: "todo", color: null, position: 0 }).execute();
    await db.insertInto("lists").values({ id: "lst_fixture", space_id: "spc_fixture", name: "General", description: null, position: 0, created_at: ts, updated_at: ts, archived_at: null }).execute();
    await db
      .insertInto("tasks")
      .values({ id: "tsk_fixture", space_id: "spc_fixture", list_id: "lst_fixture", number: 1, title: "Written by the release", status_id: "sts_fixture", created_by: "elly", created_at: ts, updated_at: ts })
      .execute();
    await db
      .insertInto("activity")
      .values({ id: "act_0000fixture", task_id: "tsk_fixture", space_id: "spc_fixture", actor_id: "elly", via: null, action: "created", summary: "elly created OLD-1", changes: null, created_at: ts })
      .execute();
  } finally {
    await db.destroy();
  }
}

async function appliedMigrations(scaffold: Scaffold<any>): Promise<string[]> {
  const { rows } = await sql<{ name: string }>`select name from tasker_migrations order by name`.execute(scaffold.db);
  return rows.map((r) => r.name);
}

async function open(url: string) {
  const scaffold = await Scaffold.open({ modules: allModules, databaseUrl: url, actor });
  cleanups.push(() => scaffold.close());
  return scaffold;
}

describe("Scaffold with every module", () => {
  it("migrates an empty database and serves the platform's and Tasker's services", async () => {
    const scaffold = await open(await sharedDatabase());
    expect(await appliedMigrations(scaffold)).toEqual([...currentMigrations].sort());
    expect(Object.keys(scaffold.services)).toEqual(expect.arrayContaining(["actors", "tokens", "activity", "tasks", "taskWrites", "spaces"]));

    await scaffold.services.spaces.createSpace({ name: "Website", key: "WEB" });
    const { created } = await scaffold.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "First" }] });
    expect(created[0]!.ref).toBe("WEB-1");
    const { entries } = await scaffold.services.activity.getActivity({ task: "WEB-1" });
    expect(entries.map((e) => e.task_ref)).toEqual(["WEB-1"]);
  });

  it("opens a database created by the current release without re-running or losing anything", async () => {
    const url = await sharedDatabase();
    await releaseFixture(url);
    const scaffold = await open(url);
    expect(await appliedMigrations(scaffold)).toEqual([...currentMigrations].sort());

    const task = await scaffold.services.tasks.getTask({ task: "OLD-1" });
    expect(task.title).toBe("Written by the release");
    const { created } = await scaffold.services.taskWrites.createTasks({ space: "OLD", tasks: [{ title: "Written after PLAT-3" }] });
    expect(created[0]!.ref).toBe("OLD-2");
    const { entries } = await scaffold.services.activity.getActivity({ space: "OLD" });
    expect(entries.map((e) => e.task_ref)).toEqual(["OLD-1", "OLD-2"]);
    // platform/0001_activity_subject (PLAT-4): the release's row keeps no subject; new rows get one.
    expect(entries.map((e) => e.subject)).toEqual([null, `task://${created[0]!.id}`]);

    const again = await open(url);
    expect(await again.services.tasks.getTask({ task: "OLD-2" })).toMatchObject({ title: "Written after PLAT-3" });
  });

  it("throws at open when another module reuses one of Tasker's service keys", async () => {
    const clash: ScaffoldModule<{ tasks: string }> = { name: "clash", migrations: {}, createServices: () => ({ tasks: "mine" }) };
    await expect(Scaffold.open({ modules: [...allModules, clash], databaseUrl: await testDatabaseUrl(), actor })).rejects.toThrow(
      'Service key "tasks" is used by both module "tasker" and module "clash".',
    );
  });
});

// decisions.md D25: the order Kysely would pick (alphabetical) isn't the order the suite needs, and
// a process may load fewer modules than the database has seen.
describe("composed migrations", () => {
  async function connect(url: string): Promise<Kysely<any>> {
    const db = await createDatabase<any>(resolveDatabaseUrl(url));
    cleanups.push(() => db.destroy());
    return db;
  }

  it("runs historical names, then platform, then modules, even when a module's name sorts before platform", async () => {
    const db = await connect(await sharedDatabase());
    const order: string[] = [];
    await migrateSources(db, [
      {
        name: "platform",
        migrations: {
          "platform/0001_label": {
            up: async (d) => {
              order.push("platform/0001_label");
              await d.schema.alterTable("base_rows").addColumn("label", "text").execute();
            },
          },
        },
      },
      {
        name: "aardvark",
        migrations: {
          "aardvark/0001_rows": {
            up: async (d) => {
              order.push("aardvark/0001_rows");
              await d.insertInto("base_rows").values({ id: "r1", label: "needs platform/0001_label" }).execute();
            },
          },
        },
      },
      {
        name: "tasker",
        migrations: {
          "0001_initial": {
            up: async (d) => {
              order.push("0001_initial");
              await d.schema.createTable("base_rows").addColumn("id", "text", (c) => c.primaryKey()).execute();
            },
          },
        },
      },
    ]);
    expect(order).toEqual(["0001_initial", "platform/0001_label", "aardvark/0001_rows"]);
    expect(await db.selectFrom("base_rows").selectAll().execute()).toEqual([{ id: "r1", label: "needs platform/0001_label" }]);
  });

  it("opens with fewer modules than the database was migrated with", async () => {
    const url = await sharedDatabase();
    const notes: ScaffoldModule<{ notes: number }> = {
      name: "notes",
      migrations: { "notes/0001_notes": { up: (d) => d.schema.createTable("notes").addColumn("id", "text", (c) => c.primaryKey()).execute() } },
      createServices: () => ({ notes: 1 }),
    };
    const both = await Scaffold.open({ modules: [taskerModule, notes], databaseUrl: url, actor });
    await both.close();

    const taskerOnly = await open(url);
    expect(await appliedMigrations(taskerOnly)).toEqual([...currentMigrations, "notes/0001_notes"].sort());
    await taskerOnly.services.spaces.createSpace({ name: "Website", key: "WEB" });

    const facade = await TaskerService.open({ databaseUrl: url, actor });
    cleanups.push(() => facade.close());
    expect((await facade.services.spaces.listSpaces()).map((s) => s.key)).toEqual(["WEB"]);
    await migrateToLatest((await connect(url)) as Kysely<any>);
  });

  it("opens a database Tasker has migrated with a set that doesn't include Tasker (D28)", async () => {
    const url = await sharedDatabase();
    await (await open(url)).services.spaces.createSpace({ name: "Website", key: "WEB" });
    const notes: ScaffoldModule<{ notes: number }> = {
      name: "notes",
      migrations: { "notes/0001_notes": { up: (d) => d.schema.createTable("notes").addColumn("id", "text", (c) => c.primaryKey()).execute() } },
      createServices: () => ({ notes: 1 }),
    };
    const notesOnly = await Scaffold.open({ modules: [notes], databaseUrl: url, actor });
    cleanups.push(() => notesOnly.close());
    expect(await appliedMigrations(notesOnly)).toEqual([...currentMigrations, "notes/0001_notes"].sort());
    expect((await notesOnly.services.activity.getActivity({ subject: "space://" })).entries).toHaveLength(1);
    // Without Tasker no resolver owns task:// or space://, so exact subjects match as given rather than refusing.
    const [space] = (await notesOnly.services.activity.getActivity({ subject: "space://" })).entries;
    expect((await notesOnly.services.activity.getActivity({ subject: space!.subject! })).entries).toHaveLength(1);
    expect((await notesOnly.services.activity.getActivity({ subject: "space://WEB" })).entries).toEqual([]);
    expect((await notesOnly.services.activity.getActivity({ subject: "task://tsk_unknown" })).entries).toEqual([]);
  });
});

// decisions.md D25: a process skips applied migrations of modules it doesn't load, but refuses to
// start when the database records a migration of a module it does load that this build doesn't
// know: a newer build has migrated the database (e.g. the HTTP server upgraded, a stdio MCP server
// still on the old dist).
describe("older build, newer database", () => {
  const noop = { up: async () => {} };

  /** Migrates a new database as a newer build would: the current migrations plus `extra`. */
  async function migratedByNewerBuild(extra: Record<string, Record<string, typeof noop>>): Promise<string> {
    const url = await sharedDatabase();
    const db = await createDatabase<any>(resolveDatabaseUrl(url));
    try {
      await migrateSources(db, [
        { name: "platform", migrations: { ...platformMigrations, ...extra.platform } },
        { name: "tasker", migrations: { ...releaseMigrations, ...extra.tasker } },
        ...Object.entries(extra).filter(([name]) => name !== "platform" && name !== "tasker").map(([name, migrations]) => ({ name, migrations })),
      ]);
    } finally {
      await db.destroy();
    }
    return url;
  }

  async function refusal(promise: Promise<unknown>): Promise<ScaffoldError> {
    const err = await promise.then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(ScaffoldError);
    return err as ScaffoldError;
  }

  it("refuses to start on a database with a newer tasker/ migration, through every entry point", async () => {
    const url = await migratedByNewerBuild({ tasker: { "tasker/0099_future": noop } });
    const err = await refusal(Scaffold.open({ modules: allModules, databaseUrl: url, actor }));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toBe('This build is older than the database: it records migration "tasker/0099_future", which this build doesn\'t define.');
    expect(err.hint).toContain("rebuild");
    await refusal(TaskerService.open({ databaseUrl: url, actor }));
    const db = await createDatabase<any>(resolveDatabaseUrl(url));
    cleanups.push(() => db.destroy());
    await refusal(migrateToLatest(db as Kysely<any>));
  });

  it("refuses a newer platform/ migration and an unknown unprefixed name", async () => {
    const platform = await migratedByNewerBuild({ platform: { "platform/0099_future": noop } });
    expect((await refusal(Scaffold.open({ modules: allModules, databaseUrl: platform, actor }))).message).toContain('"platform/0099_future"');

    const url = await sharedDatabase();
    const db = await createDatabase<any>(resolveDatabaseUrl(url));
    cleanups.push(() => db.destroy());
    await migrateToLatest(db as Kysely<any>);
    await db.insertInto("tasker_migrations").values({ name: "0099_mystery", timestamp: new Date().toISOString() }).execute();
    const err = await refusal(Scaffold.open({ modules: allModules, databaseUrl: url, actor }));
    expect(err.message).toContain('"0099_mystery"');
    expect(err.details).toEqual({ unknown: ["0099_mystery"] });
  });

  it("still starts with a subset of modules when a module it doesn't load is newer", async () => {
    const url = await migratedByNewerBuild({ notes: { "notes/0001_notes": noop, "notes/0002_newer": noop } });
    const scaffold = await open(url);
    expect(await appliedMigrations(scaffold)).toEqual([...currentMigrations, "notes/0001_notes", "notes/0002_newer"].sort());
    await scaffold.services.spaces.createSpace({ name: "Website", key: "WEB" });
  });
});
