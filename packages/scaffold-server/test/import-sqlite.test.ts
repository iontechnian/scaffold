// PLAT-15 (instance.md §1, decisions.md D86 (5)): `scaffold-server import-sqlite <file>` copies a
// SQLite database into an empty Postgres one. The fixture (fixtures/sqlite-fixture, made by
// fixtures/make-sqlite-fixture.mjs) was written by the last build that had SQLite.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql, type Kysely } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, migrateToLatest, platformMigrations, resolveDatabaseUrl } from "@scaffold/platform-core";
import { copyBlobs } from "../src/import-sqlite/copy-blobs.js";
import { runImportSqliteCommand } from "../src/import-sqlite/command.js";
import { SqliteSource } from "../src/import-sqlite/sqlite-source.js";
import { coreModules, openServer } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const FIXTURE_DIR = fileURLToPath(new URL("./fixtures/sqlite-fixture", import.meta.url));
const FIXTURE = join(FIXTURE_DIR, "tasker.sqlite");
const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const Sqlite = createRequire(import.meta.url)("better-sqlite3");
const SOURCES = [{ name: "platform", migrations: platformMigrations }, ...coreModules];

const cleanups: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function emptyDatabase(): Promise<string> {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  return db.url;
}

/** Runs the command in process, against `url`, returning its exit code and output. */
async function importInto(url: string, ...args: string[]) {
  vi.stubEnv("SCAFFOLD_DATABASE_URL", url);
  const out: string[] = [];
  const err: string[] = [];
  const code = await runImportSqliteCommand(args, (l) => out.push(l), (l) => err.push(l));
  return { code, out: out.join("\n"), err: err.join("\n") };
}

async function withTarget<T>(url: string, fn: (db: Kysely<any>) => Promise<T>): Promise<T> {
  const db: Kysely<any> = await createDatabase(resolveDatabaseUrl(url));
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

/** A copy of the fixture to change, in a temp dir. */
function fixtureCopy(change: (db: any) => void): string {
  const file = join(tempDir("scaffold-import-src-"), "tasker.db");
  copyFileSync(FIXTURE, file);
  const db = new Sqlite(file);
  try {
    change(db);
  } finally {
    db.close();
  }
  return file;
}

const fixtureMigrations = (): string[] => {
  const db = new Sqlite(FIXTURE, { readonly: true });
  try {
    return db.prepare("select name from tasker_migrations").all().map((r: { name: string }) => r.name);
  } finally {
    db.close();
  }
};

describe("scaffold-server import-sqlite", () => {
  it("copies the SQLite fixture and its files into an empty database, which the server then opens, from the built bin", async () => {
    const url = await emptyDatabase();
    const dataDir = tempDir("scaffold-import-data-");
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    const r = spawnSync(process.execPath, [BIN, "import-sqlite", FIXTURE, "--data-dir", FIXTURE_DIR], {
      env: { ...env, SCAFFOLD_DATABASE_URL: url, SCAFFOLD_DATA_DIR: dataDir },
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`The target was empty: migrated it to the source's ${fixtureMigrations().length} migrations.`);
    expect(r.stdout).toContain("Blob store: copied 2 files");
    expect(r.stdout).toMatch(/^tasks\s+7\s+7$/m);
    expect(r.stdout).toMatch(/^activity\s+70\s+70$/m);
    expect(r.stdout).toContain("every count matches");

    // The server opens the copy (running any migrations newer than the fixture) and reads it back.
    vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
    const svc = await openServer({ databaseUrl: url, actor: { id: "admin", kind: "human" } });
    cleanups.push(() => svc.close());
    const task = await svc.services.tasks.getTask({ task: "SMK-2" });
    expect(task.subtasks.map((s: { ref: string }) => s.ref)).toEqual(["SMK-3", "SMK-4"]);
    expect(task.checklist.map((i: { text: string }) => i.text)).toEqual(["Routes drafted", "Validation added", "Tests pass"]);
    const asset = await svc.services.assets.getAsset("ast_1madf6fad0000nc3m56");
    const chunks: Buffer[] = [];
    for await (const c of (await svc.services.assets.openContent(asset.id)).body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(c));
    expect(createHash("sha256").update(Buffer.concat(chunks)).digest("hex")).toBe(asset.sha256);
    const created = await svc.services.taskWrites.createTasks({ space: "SMK", tasks: [{ title: "After the move" }] });
    expect(created.created[0]!.ref).toBe("SMK-8");
  });

  it("refuses a target that already has rows, and imports into one already migrated to the source's version", async () => {
    const url = await emptyDatabase();
    const wanted = new Set(fixtureMigrations());
    await withTarget(url, (db) => migrateToLatest(db, SOURCES.map((s) => ({ name: s.name, migrations: Object.fromEntries(Object.entries(s.migrations).filter(([n]) => wanted.has(n))) }))));
    const first = await importInto(url, FIXTURE);
    expect(first.err).toBe("");
    expect(first.code).toBe(0);
    expect(first.out).not.toContain("The target was empty");

    const again = await importInto(url, FIXTURE);
    expect(again.code).toBe(1);
    expect(again.err).toContain("The target database already has rows (in activity, actors,");
    expect(again.err).toContain("Import into an empty Postgres database");
  });

  it("refuses a target whose applied migrations differ from the source's", async () => {
    const url = await emptyDatabase();
    const svc = await openServer({ databaseUrl: url, actor: { id: "admin", kind: "human" } });
    await svc.close();
    await withTarget(url, (db) => sql`delete from tasker_migrations where name = 'tasker/0011_folders'`.execute(db));
    const r = await importInto(url, FIXTURE);
    expect(r.code).toBe(1);
    expect(r.err).toContain("The target's applied migrations don't match the SQLite database's: missing tasker/0011_folders");
    expect(r.err).toContain("don't start the server on it first");
  });

  it("refuses a source with a migration this build doesn't know, before touching the target", async () => {
    const url = await emptyDatabase();
    const file = fixtureCopy((db) => db.prepare("insert into tasker_migrations (name, timestamp) values ('tasker/9999_future', '2027-01-01T00:00:00.000Z')").run());
    const r = await importInto(url, file);
    expect(r.code).toBe(1);
    expect(r.err).toContain("records migration this build doesn't define: tasker/9999_future");
    expect(await withTarget(url, async (db) => (await db.introspection.getTables()).length)).toBe(0);
  });

  it("rolls everything back when the copied rows break a foreign key", async () => {
    const url = await emptyDatabase();
    const file = fixtureCopy((db) => {
      db.pragma("foreign_keys = off");
      db.prepare("delete from statuses where id = (select status_id from tasks limit 1)").run();
    });
    const r = await importInto(url, file);
    expect(r.code).toBe(1);
    expect(r.err).toContain("The copied rows break a foreign key");
    expect(r.err).toContain("Nothing was imported.");
    const tasks = await withTarget(url, async (db) => Number((await db.selectFrom("tasks").select(sql<string>`count(*)`.as("n")).executeTakeFirstOrThrow()).n));
    expect(tasks).toBe(0);
  });

  it("says what is wrong with the arguments, the file or the data dir", async () => {
    const url = await emptyDatabase();
    expect((await importInto(url)).err).toContain("Pass exactly one SQLite file.");
    expect((await importInto(url, "/nonexistent/tasker.db")).err).toContain("No SQLite database at /nonexistent/tasker.db.");
    const r = await importInto(url, FIXTURE, "--data-dir", tempDir("scaffold-import-nodata-"));
    expect(r.code).toBe(1);
    expect(r.err).toContain("has no blobs/ folder, so it isn't the old data dir");
  });

  it("repairs a blob an interrupted run left cut short, and keeps intact ones", async () => {
    const good = "acd5cc1233b02ba6828bc1e887854599fa2fdc0fd4a4daa2c0d9a1fcbb433ad0";
    const cut = "c414cd0e204de974f73753c7e28d7638e7b3691bb8b1a2bab6b25bb7fed7ce77";
    const blob = (root: string, sha: string) => join(root, "blobs", sha.slice(0, 2), sha.slice(2, 4), sha);
    const to = tempDir("scaffold-import-blobs-");
    for (const sha of [good, cut]) mkdirSync(join(blob(to, sha), ".."), { recursive: true });
    copyFileSync(blob(FIXTURE_DIR, good), blob(to, good));
    writeFileSync(blob(to, cut), readFileSync(blob(FIXTURE_DIR, cut)).subarray(0, 10));
    const report = await copyBlobs(FIXTURE_DIR, to, [good, cut]);
    expect(report).toEqual({ copied: 1, present: 1, missing: [] });
    expect(readFileSync(blob(to, cut))).toEqual(readFileSync(blob(FIXTURE_DIR, cut)));

    // A file damaged in the old store too is copied but reported.
    const from = tempDir("scaffold-import-oldblobs-");
    mkdirSync(join(blob(from, cut), ".."), { recursive: true });
    writeFileSync(blob(from, cut), "damaged");
    expect(await copyBlobs(from, tempDir("scaffold-import-blobs2-"), [cut])).toEqual({ copied: 1, present: 0, missing: [cut] });
  });

  it("reads the SQLite file from one snapshot, so writes during the import aren't mixed in", async () => {
    const file = fixtureCopy((db) => db.pragma("journal_mode = wal"));
    const source = await SqliteSource.open(file);
    try {
      const before = source.count("statuses");
      const writer = new Sqlite(file);
      writer.prepare("delete from task_tags").run();
      writer.prepare("insert into statuses select 'sts_extra', space_id, 'Extra', category, color, position + 100, description from statuses limit 1").run();
      writer.close();
      expect(source.count("statuses")).toBe(before);
      expect(source.rows("task_tags", source.columns("task_tags"))).toHaveLength(1);
    } finally {
      source.close();
    }
  });
});
