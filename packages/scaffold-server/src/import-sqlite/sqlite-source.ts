import { existsSync } from "node:fs";
import { ScaffoldError } from "@scaffold/platform-core";

/** The part of better-sqlite3 the importer uses, typed here so the optional package needs no types to build. */
interface SqliteStatement {
  all(...params: unknown[]): Record<string, unknown>[];
  get(...params: unknown[]): Record<string, unknown> | undefined;
  safeIntegers(on?: boolean): SqliteStatement;
}
interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  exec(sql: string): void;
  close(): void;
}
type SqliteConstructor = new (file: string, options: { readonly: boolean; fileMustExist: boolean }) => SqliteDatabase;

/** The bookkeeping tables of the migrator (platform-core's `migrate.ts`): compared, never copied. */
export const MIGRATION_TABLES: ReadonlySet<string> = new Set(["tasker_migrations", "tasker_migrations_lock"]);

/**
 * A SQLite database written by scaffold before it became Postgres only (decisions.md D86 (5)),
 * opened read-only. `better-sqlite3` is an optional dependency of scaffold-server, loaded here and
 * nowhere else, only when `scaffold-server import-sqlite` runs.
 *
 * Every read happens in one read transaction, opened by `open` and ended by `close`, so the tables,
 * their columns, rows and counts all come from the same snapshot even if another process writes
 * to the file meanwhile (its writes after the snapshot are simply not seen).
 */
export class SqliteSource {
  private constructor(
    readonly file: string,
    private readonly db: SqliteDatabase,
  ) {}

  static async open(file: string): Promise<SqliteSource> {
    if (!existsSync(file)) {
      throw new ScaffoldError("NOT_FOUND", `No SQLite database at ${file}.`, "Pass the path of the old database file, e.g. ~/.scaffold/tasker/tasker.db.");
    }
    const Database = await loadBetterSqlite3();
    let db: SqliteDatabase;
    try {
      db = new Database(file, { readonly: true, fileMustExist: true });
      // The snapshot starts at the first read after BEGIN.
      db.exec("begin");
      db.prepare("select count(*) from sqlite_master").get();
    } catch (err) {
      throw new ScaffoldError("VALIDATION", `${file} is not a readable SQLite database: ${(err as Error).message}`, "Pass the old scaffold database file (tasker.db), not its -wal or -shm file.");
    }
    return new SqliteSource(file, db);
  }

  /** User tables, by name, without SQLite's own (`sqlite_*`). */
  tables(): string[] {
    return this.db
      .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite\\_%' escape '\\' order by name")
      .all()
      .map((r) => r.name as string);
  }

  columns(table: string): string[] {
    return this.db.prepare(`select name from pragma_table_info(?) order by cid`).all(table).map((r) => r.name as string);
  }

  /** The migrations the database records; throws when it has no migration table (not a scaffold database). */
  appliedMigrations(): string[] {
    if (!this.tables().includes("tasker_migrations")) {
      throw new ScaffoldError("VALIDATION", `${this.file} has no tasker_migrations table, so it isn't a scaffold database.`, "Pass the old scaffold database file, e.g. ~/.scaffold/tasker/tasker.db.");
    }
    return this.db.prepare("select name from tasker_migrations order by name").all().map((r) => r.name as string);
  }

  count(table: string): number {
    return Number(this.db.prepare(`select count(*) as n from ${quote(table)}`).get()!.n);
  }

  /**
   * Every row of a table, in rowid order where there is one. Integers come as `bigint` from SQLite
   * and are handed on as numbers when they fit, else as their decimal text, so none loses digits.
   */
  rows(table: string, columns: readonly string[]): Record<string, unknown>[] {
    const list = columns.map(quote).join(", ");
    const rows = this.db.prepare(`select ${list} from ${quote(table)}`).safeIntegers(true).all();
    for (const row of rows) {
      for (const [k, v] of Object.entries(row)) if (typeof v === "bigint") row[k] = Number.isSafeInteger(Number(v)) ? Number(v) : v.toString();
    }
    return rows;
  }

  /** The content hashes of the assets whose file the blob store should hold (Docs' `ready` assets). */
  readyBlobHashes(): string[] {
    if (!this.tables().includes("assets")) return [];
    return this.db.prepare("select distinct sha256 from assets where status = 'ready' order by sha256").all().map((r) => r.sha256 as string);
  }

  close(): void {
    this.db.exec("commit");
    this.db.close();
  }
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function loadBetterSqlite3(): Promise<SqliteConstructor> {
  // A variable, so TypeScript doesn't resolve the optional package at build time.
  const name = "better-sqlite3";
  try {
    const mod = (await import(name)) as { default: SqliteConstructor };
    return mod.default;
  } catch (err) {
    throw new ScaffoldError(
      "VALIDATION",
      `better-sqlite3, which reading a SQLite database needs, isn't installed or didn't build: ${(err as Error).message}`,
      "It is an optional dependency of @scaffold/scaffold-server: run `npm install better-sqlite3 -w @scaffold/scaffold-server` in the checkout (it needs a C++ toolchain where no prebuilt binary fits), then run the import again.",
    );
  }
}
