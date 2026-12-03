// The module contract with fake modules (no Tasker): migrations are composed, services merged,
// collisions refused and needs passed through. In-memory SQLite; Tasker's own suite covers Postgres.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DummyDriver, Kysely, MysqlAdapter, sql, MysqlIntrospector, MysqlQueryCompiler } from "kysely";
import { composeMigrations, createDatabase, migrateToLatest, migrationPasses, platformMigrations, resolveDatabaseUrl, Scaffold, ScaffoldError, withNeeds, type ScaffoldModule } from "../src/index.js";
import { platformTables } from "./platform-tables.js";

const actor = { id: "elly", kind: "human" as const };
// The fakes don't create the platform's tables (Tasker's migrations do, decisions.md D23), so don't record the actor.
const base = { databaseUrl: "sqlite::memory:", actor, register: false } as const;

const notes: ScaffoldModule<{ notes: { tables: () => Promise<string[]> } }> = {
  name: "notes",
  migrations: {
    "notes/0001_notes": { up: (db) => db.schema.createTable("notes").addColumn("id", "text", (c) => c.primaryKey()).execute() },
  },
  createServices: (root) => ({
    notes: {
      tables: async () => (await sql<{ name: string }>`select name from sqlite_master where type = 'table' order by name`.execute(root.db)).rows.map((r) => r.name),
    },
  }),
};

const pins: ScaffoldModule<{ pins: { scopeWho: string } }> = {
  name: "pins",
  migrations: { "pins/0001_pins": { up: (db) => db.schema.createTable("pins").addColumn("id", "text").execute() } },
  createServices: (_root, scope) => ({ pins: { scopeWho: scope.who } }),
};

describe("Scaffold.open", () => {
  it("runs every module's migrations in one table and merges their services with the platform's", async () => {
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables, notes, pins] });
    try {
      expect(Object.keys(scaffold.services).sort()).toEqual(["activity", "actors", "links", "notes", "pins", "tokenAccess", "tokens"]);
      expect(await scaffold.services.notes.tables()).toEqual(expect.arrayContaining(["notes", "pins", "tasker_migrations"]));
      const { rows } = await sql<{ name: string }>`select name from tasker_migrations order by name`.execute(scaffold.db);
      expect(rows.map((r) => r.name)).toEqual(["0001_initial", "notes/0001_notes", "pins/0001_pins", "platform/0001_activity_subject", "platform/0002_roles", "platform/0003_unlink_token_agents"]);
      expect(scaffold.services.pins.scopeWho).toBe("elly");
    } finally {
      await scaffold.close();
    }
  });

  it("throws if two modules use the same service key, or one reuses a platform key", async () => {
    const alsoNotes: ScaffoldModule<{ notes: number }> = { name: "also-notes", migrations: {}, createServices: () => ({ notes: 1 }) };
    await expect(Scaffold.open({ ...base, modules: [notes, alsoNotes] })).rejects.toThrow('Service key "notes" is used by both module "notes" and module "also-notes".');
    const actors: ScaffoldModule<{ actors: number }> = { name: "people", migrations: {}, createServices: () => ({ actors: 1 }) };
    const err = await Scaffold.open({ ...base, modules: [actors] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).code).toBe("CONFLICT");
    expect((err as ScaffoldError).message).toContain('"actors" is used by both platform and module "people"');
  });

  it("checks the module set before opening the database, so a bad set leaves no new SQLite file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-open-"));
    try {
      const file = join(dir, "sub", "never.db");
      const alsoNotes: ScaffoldModule<{ notes: number }> = { name: "also-notes", migrations: {}, createServices: () => ({ notes: 1 }) };
      await expect(Scaffold.open({ ...base, databaseUrl: `sqlite:${file}`, modules: [notes, alsoNotes] })).rejects.toThrow('Service key "notes"');
      const subjects = { activitySubjects: () => ({}) as never };
      const a: ScaffoldModule<{ a: number }> = { name: "a", migrations: {}, createServices: () => ({ a: 1 }), ...subjects };
      const b: ScaffoldModule<{ b: number }> = { name: "b", migrations: {}, createServices: () => ({ b: 1 }), ...subjects };
      await expect(Scaffold.open({ ...base, databaseUrl: `sqlite:${file}`, modules: [a, b] })).rejects.toThrow("both provide activity subjects");
      expect(existsSync(join(dir, "sub"))).toBe(false);
      // An existing 0-byte file is new too: refused before it is opened, and left untouched.
      const empty = join(dir, "empty.db");
      writeFileSync(empty, "");
      const emptyErr = await Scaffold.open({ ...base, databaseUrl: `sqlite:${empty}`, modules: [notes] }).catch((e: unknown) => e);
      expect((emptyErr as ScaffoldError).message).toContain(`Cannot create the new database "${empty}"`);
      expect(statSync(empty).size).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("throws if a module's migration carries another module's prefix, or a module is repeated", async () => {
    const copy: ScaffoldModule<{ copy: number }> = { name: "copy", migrations: { "notes/0001_notes": notes.migrations["notes/0001_notes"]! }, createServices: () => ({ copy: 1 }) };
    const err = await Scaffold.open({ ...base, modules: [notes, copy] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).code).toBe("VALIDATION");
    expect((err as ScaffoldError).message).toBe('Migration "notes/0001_notes" of copy has the prefix "notes/", which belongs to another source.');
    expect((err as ScaffoldError).hint).toContain('"copy/0001_notes"');
    await expect(Scaffold.open({ ...base, modules: [notes, notes] })).rejects.toThrow('Module "notes" is loaded twice.');
  });

  it("wraps a failing migration in a ScaffoldError with a recovery hint", async () => {
    const broken: ScaffoldModule<{ broken: number }> = {
      name: "broken",
      migrations: { "broken/0001_bad": { up: (db) => db.schema.alterTable("missing_table").addColumn("x", "text").execute() } },
      createServices: () => ({ broken: 1 }),
    };
    const err = await Scaffold.open({ ...base, modules: [platformTables, broken] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).code).toBe("CONFLICT");
    expect((err as ScaffoldError).message).toMatch(/^Database migration failed at broken\/0001_bad \(broken migrations\): .*missing_table/);
    expect((err as ScaffoldError).hint).toContain("start again");
    expect((err as ScaffoldError).details).toMatchObject({ pass: "broken", migration: "broken/0001_bad" });
  });

  it("reserves the module name platform", async () => {
    const platform: ScaffoldModule<{ extra: number }> = { name: "platform", migrations: {}, createServices: () => ({ extra: 1 }) };
    await expect(Scaffold.open({ ...base, modules: [platform] })).rejects.toThrow('The module name "platform" is reserved.');
  });

  it("refuses a module set that doesn't create the platform's tables on a database that lacks them", async () => {
    for (const register of [true, false]) {
      const err = await Scaffold.open({ ...base, register, modules: [notes] }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ScaffoldError);
      expect((err as ScaffoldError).code).toBe("VALIDATION");
      expect((err as ScaffoldError).message).toContain("no loaded module creates them");
      expect((err as ScaffoldError).hint).toContain("Load taskerModule");
    }
  });

  it("refuses that set before creating a new SQLite file, so none is left behind", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-open-"));
    try {
      const file = join(dir, "sub", "new.db");
      for (const register of [true, false]) {
        const err = await Scaffold.open({ ...base, register, databaseUrl: `sqlite:${file}`, modules: [notes] }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ScaffoldError);
        expect((err as ScaffoldError).code).toBe("VALIDATION");
        expect((err as ScaffoldError).message).toContain("no loaded module creates them");
        expect((err as ScaffoldError).hint).toContain("Load taskerModule");
      }
      expect(existsSync(join(dir, "sub"))).toBe(false);
      // An existing 0-byte file is new too: refused before it is opened, and left untouched.
      const empty = join(dir, "empty.db");
      writeFileSync(empty, "");
      const emptyErr = await Scaffold.open({ ...base, databaseUrl: `sqlite:${empty}`, modules: [notes] }).catch((e: unknown) => e);
      expect((emptyErr as ScaffoldError).message).toContain(`Cannot create the new database "${empty}"`);
      expect(statSync(empty).size).toBe(0);
      // A path whose stat throws (Node returns undefined for ENOENT/ENOTDIR but throws ELOOP and
      // EACCES) keeps the ScaffoldError too. POSIX only: symlinks and chmod 000 need it, and root ignores modes.
      if (process.platform !== "win32") {
        symlinkSync(join(dir, "loop-b"), join(dir, "loop-a"));
        symlinkSync(join(dir, "loop-a"), join(dir, "loop-b"));
        const unreachable = [join(dir, "loop-a")];
        if (process.getuid?.() !== 0) {
          mkdirSync(join(dir, "locked"), { mode: 0o000 });
          unreachable.push(join(dir, "locked", "x.db"));
        }
        for (const path of unreachable) {
          const statErr = await Scaffold.open({ ...base, databaseUrl: `sqlite:${path}`, modules: [notes] }).catch((e: unknown) => e);
          expect(statErr).toBeInstanceOf(ScaffoldError);
          expect((statErr as ScaffoldError).message).toContain(`Cannot create the new database "${path}"`);
          expect((statErr as ScaffoldError).hint).toContain("Load taskerModule");
        }
      }
      // A module set that creates the tables makes the file; after that, a subset may open it.
      await (await Scaffold.open({ ...base, databaseUrl: `sqlite:${file}`, modules: [platformTables] })).close();
      await (await Scaffold.open({ ...base, databaseUrl: `sqlite:${file}`, modules: [notes] })).close();
    } finally {
      if (existsSync(join(dir, "locked"))) chmodSync(join(dir, "locked"), 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives a direct migrateToLatest the same refusal as Scaffold.open", async () => {
    const db = await createDatabase<any>(resolveDatabaseUrl("sqlite::memory:"));
    try {
      const err = await migrateToLatest(db, [{ name: "platform", migrations: platformMigrations }, notes]).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ScaffoldError);
      expect((err as ScaffoldError).code).toBe("VALIDATION");
      expect((err as ScaffoldError).hint).toContain("Load taskerModule");
    } finally {
      await db.destroy();
    }
  });

  it("explains how to recover when the actor can't be recorded because no module creates the actors table", async () => {
    // The platform's migrations need `actors`, so a module drops it afterwards to leave the table missing.
    const dropsActors: ScaffoldModule<{}> = { name: "drops", migrations: { "drops/0001_actors": { up: (db) => db.schema.dropTable("actors").execute() } }, createServices: () => ({}) };
    const err = await Scaffold.open({ ...base, register: true, modules: [platformTables, notes, dropsActors] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).hint).toContain("register: false");
  });

  it("passes the needs the composition supplies with withNeeds, for every scope", async () => {
    interface GreeterNeeds {
      greet: (who: string) => string;
    }
    const greeter: ScaffoldModule<{ greeting: string }, GreeterNeeds> = {
      name: "greeter",
      migrations: {},
      createServices: (_root, scope, needs) => ({ greeting: needs.greet(scope.who) }),
    };
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables, withNeeds(greeter, { greet: (who) => `hello ${who}` })] });
    try {
      expect(scaffold.services.greeting).toBe("hello elly");
      const other = await Scaffold.open({ ...base, modules: [platformTables, withNeeds(greeter, { greet: (who) => `hi ${who}` })], actor: { id: "bob" } });
      expect(other.services.greeting).toBe("hi bob");
      await other.close();
    } finally {
      await scaffold.close();
    }
  });

  it("refuses activity filters by task or space when no module labels activity", async () => {
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables] });
    try {
      await expect(scaffold.services.activity.getActivity({ task: "WEB-1" })).rejects.toThrow("needs the tasker module");
    } finally {
      await scaffold.close();
    }
  });
});

describe("migrationPasses", () => {
  it("runs historical (unprefixed) names first, then the platform's, then each module's in load order", () => {
    const up = async () => {};
    const passes = migrationPasses([
      { name: "platform", migrations: { "platform/0001_x": { up } } },
      { name: "tasker", migrations: { "0001_initial": { up }, "tasker/0009_y": { up } } },
      { name: "alpha", migrations: { "alpha/0001_z": { up } } },
    ]);
    expect(passes.map((p) => [p.name, Object.keys(p.migrations)])).toEqual([
      ["historical", ["0001_initial"]],
      ["platform", ["platform/0001_x"]],
      ["tasker", ["tasker/0009_y"]],
      ["alpha", ["alpha/0001_z"]],
    ]);
  });
});

describe("migration names", () => {
  const up = async () => {};
  const errorOf = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e as ScaffoldError;
    }
    throw new Error("expected a throw");
  };

  it("accepts prefixed names from their own source and Tasker's historical names from tasker", () => {
    expect(Object.keys(composeMigrations([
      { name: "tasker", migrations: { "0001_initial": { up }, "0008_custom_fields": { up }, "tasker/0009_x": { up } } },
      { name: "docs", migrations: { "docs/0001_docs": { up } } },
    ]))).toEqual(["0001_initial", "0008_custom_fields", "tasker/0009_x", "docs/0001_docs"]);
  });

  it("rejects an unprefixed name from any other source, or one outside the historical set", () => {
    const fromDocs = errorOf(() => migrationPasses([{ name: "docs", migrations: { "0001_docs": { up } } }]));
    expect(fromDocs).toBeInstanceOf(ScaffoldError);
    expect(fromDocs.code).toBe("VALIDATION");
    expect(fromDocs.message).toBe('Migration "0001_docs" of docs has no "docs/" prefix.');
    expect(fromDocs.hint).toContain('"docs/0001_docs"');
    const newTasker = errorOf(() => migrationPasses([{ name: "tasker", migrations: { "0009_evidence": { up } } }]));
    expect(newTasker.hint).toContain('"tasker/0009_evidence"');
    const historicalElsewhere = errorOf(() => migrationPasses([{ name: "platform", migrations: { "0001_initial": { up } } }]));
    expect(historicalElsewhere.message).toBe('Migration "0001_initial" of platform has no "platform/" prefix.');
  });

  it("rejects a prefix that isn't the source's name", () => {
    const err = errorOf(() => migrationPasses([{ name: "diagram", migrations: { "docs/0002_shapes": { up } } }]));
    expect(err.code).toBe("VALIDATION");
    expect(err.hint).toContain('"diagram/0002_shapes"');
  });

  it("rejects the same name from two sources of the same name", () => {
    const err = errorOf(() => composeMigrations([
      { name: "notes", migrations: { "notes/0001_notes": { up } } },
      { name: "notes", migrations: { "notes/0001_notes": { up } } },
    ]));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toBe('Migration "notes/0001_notes" is defined by both notes and notes.');
  });
});

describe("platform/0001_activity_subject", () => {
  it("refuses a dialect it has no index definition for, instead of falling back to SQLite's", async () => {
    const db = new Kysely<any>({
      dialect: {
        createAdapter: () => new MysqlAdapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (k) => new MysqlIntrospector(k),
        createQueryCompiler: () => new MysqlQueryCompiler(),
      },
    });
    const err = await platformMigrations["platform/0001_activity_subject"]!.up(db).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).code).toBe("VALIDATION");
    expect((err as ScaffoldError).message).toContain("MysqlAdapter");
    await db.destroy();
  });
});
