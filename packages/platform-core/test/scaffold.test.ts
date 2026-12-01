// The module contract with fake modules (no Tasker): migrations are composed, services merged,
// collisions refused and needs passed through. In-memory SQLite; Tasker's own suite covers Postgres.
import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { migrationPasses, Scaffold, ScaffoldError, withNeeds, type ScaffoldModule } from "../src/index.js";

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
    const scaffold = await Scaffold.open({ ...base, modules: [notes, pins] });
    try {
      expect(Object.keys(scaffold.services).sort()).toEqual(["activity", "actors", "notes", "pins", "tokens"]);
      expect(await scaffold.services.notes.tables()).toEqual(expect.arrayContaining(["notes", "pins", "tasker_migrations"]));
      const { rows } = await sql<{ name: string }>`select name from tasker_migrations order by name`.execute(scaffold.db);
      expect(rows.map((r) => r.name)).toEqual(["notes/0001_notes", "pins/0001_pins"]);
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

  it("throws if a migration name or a module is repeated", async () => {
    const copy: ScaffoldModule<{ copy: number }> = { name: "copy", migrations: { "notes/0001_notes": notes.migrations["notes/0001_notes"]! }, createServices: () => ({ copy: 1 }) };
    const err = await Scaffold.open({ ...base, modules: [notes, copy] }).catch((e: unknown) => e);
    expect((err as ScaffoldError).message).toBe('Migration "notes/0001_notes" is defined by both notes and copy.');
    expect((err as ScaffoldError).hint).toContain('"copy/0001_notes"');
    await expect(Scaffold.open({ ...base, modules: [notes, notes] })).rejects.toThrow('Module "notes" is loaded twice.');
  });

  it("reserves the module name platform", async () => {
    const platform: ScaffoldModule<{ extra: number }> = { name: "platform", migrations: {}, createServices: () => ({ extra: 1 }) };
    await expect(Scaffold.open({ ...base, modules: [platform] })).rejects.toThrow('The module name "platform" is reserved.');
  });

  it("explains how to recover when the actor can't be recorded because no module creates the platform's tables", async () => {
    const err = await Scaffold.open({ ...base, register: true, modules: [notes] }).catch((e: unknown) => e);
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
    const scaffold = await Scaffold.open({ ...base, modules: [withNeeds(greeter, { greet: (who) => `hello ${who}` })] });
    try {
      expect(scaffold.services.greeting).toBe("hello elly");
      const other = await Scaffold.open({ ...base, modules: [withNeeds(greeter, { greet: (who) => `hi ${who}` })], actor: { id: "bob" } });
      expect(other.services.greeting).toBe("hi bob");
      await other.close();
    } finally {
      await scaffold.close();
    }
  });

  it("refuses activity filters by task or space when no module labels activity", async () => {
    const scaffold = await Scaffold.open({ ...base, modules: [] });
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
