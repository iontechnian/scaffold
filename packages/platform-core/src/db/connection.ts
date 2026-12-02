import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Kysely, PostgresDialect, sql } from "kysely";
import type { DatabaseIntrospector, SchemaMetadata, TableMetadata } from "kysely";
import { envName, readEnv } from "../shared/env.js";
import type { PlatformDB } from "./schema.js";
import { retryWhileBusy } from "./sqlite-busy.js";
import { LockingSqliteDialect } from "./sqlite-migration-lock.js";

/**
 * Storage is selected by a single URL so swapping backends is a config change only:
 *   sqlite:/abs/path/tasker.db   sqlite:./relative.db   sqlite:~/x.db   sqlite::memory:
 *   postgres://user:pass@host:5432/dbname
 */
export type DatabaseConfig =
  | { driver: "sqlite"; path: string }
  | { driver: "postgres"; connectionString: string };

export const DEFAULT_SQLITE_PATH = join(homedir(), ".scaffold", "tasker", "tasker.db");

export function resolveDatabaseUrl(url?: string): DatabaseConfig {
  const value = (url ?? readEnv("DATABASE_URL") ?? "").trim();
  if (!value) return { driver: "sqlite", path: DEFAULT_SQLITE_PATH };
  if (value.startsWith("postgres://") || value.startsWith("postgresql://")) {
    return { driver: "postgres", connectionString: value };
  }
  if (value.startsWith("sqlite:")) {
    const raw = value.slice("sqlite:".length);
    if (raw === ":memory:") return { driver: "sqlite", path: ":memory:" };
    const expanded = raw.startsWith("~") ? join(homedir(), raw.slice(1)) : raw;
    return { driver: "sqlite", path: resolve(expanded) };
  }
  const source = url !== undefined ? "database URL" : envName("DATABASE_URL");
  throw new Error(`Unsupported ${source} "${value}". Use "sqlite:<path>" or "postgres://user:pass@host/db".`);
}

/**
 * Opens a connection. `D` is the database type the caller sees: the composed set of modules
 * (`Scaffold.open`) or one module's `DB`; it doesn't change what is opened.
 */
export async function createDatabase<D extends PlatformDB = PlatformDB>(config: DatabaseConfig): Promise<Kysely<D>> {
  if (config.driver === "sqlite") {
    const { default: Database } = await import("better-sqlite3");
    if (config.path !== ":memory:") mkdirSync(dirname(config.path), { recursive: true });
    const sqlite = new Database(config.path);
    try {
      // WAL + busy timeout let several MCP servers and the web server share one file safely.
      sqlite.pragma("busy_timeout = 5000");
      // Switching a new file to WAL needs an exclusive lock. When two processes open the same new file
      // at once (D25), SQLite answers one of them SQLITE_BUSY straight away, without the busy timeout,
      // since both waiting could deadlock; so retry for as long as that timeout would have waited.
      await retryWhileBusy(() => sqlite.pragma("journal_mode = WAL"), 5000);
      sqlite.pragma("foreign_keys = ON");
    } catch (err) {
      // The caller never gets the handle, so nothing else would close it. A failing close mustn't
      // hide the error that got us here.
      try {
        sqlite.close();
      } catch {}
      throw err;
    }
    return new Kysely<D>({ dialect: new LockingSqliteDialect({ database: sqlite }) });
  }

  let pg: any;
  try {
    pg = await import("pg");
  } catch {
    throw new Error('Postgres support requires the "pg" package. Install it with: npm install pg');
  }
  const Pool = pg.default?.Pool ?? pg.Pool;
  return new Kysely<D>({
    dialect: new CurrentSchemaPostgresDialect({ pool: new Pool({ connectionString: config.connectionString }) }),
  });
}

/**
 * Kysely's stock Postgres introspector lists tables in *every* schema. Its Migrator uses that to
 * decide whether its bookkeeping tables exist, so another schema holding scaffold tables (a second
 * instance, a parallel test run) makes it skip creating them here, and a schema dropped
 * mid-query makes it fail outright (TASKER-24). Scaffold only ever works in the connection's
 * current schema (the search_path target), so introspect just that one.
 */
class CurrentSchemaPostgresDialect extends PostgresDialect {
  override createIntrospector(db: Kysely<any>): DatabaseIntrospector {
    return new CurrentSchemaIntrospector(db);
  }
}

class CurrentSchemaIntrospector implements DatabaseIntrospector {
  constructor(private readonly db: Kysely<any>) {}

  async getSchemas(): Promise<SchemaMetadata[]> {
    const { rows } = await sql<{ name: string }>`select current_schema() as name`.execute(this.db);
    return rows.filter((r) => r.name);
  }

  async getTables(): Promise<TableMetadata[]> {
    const { rows } = await sql<{
      schema: string;
      table: string;
      table_type: string;
      column: string | null;
      data_type: string | null;
      is_nullable: string | null;
      column_default: string | null;
    }>`
      select t.table_schema as schema, t.table_name as table, t.table_type,
             c.column_name as column, c.data_type, c.is_nullable, c.column_default
      from information_schema.tables t
      left join information_schema.columns c
        on c.table_schema = t.table_schema and c.table_name = t.table_name
      where t.table_schema = current_schema()
      order by t.table_name, c.ordinal_position`.execute(this.db);
    const tables = new Map<string, TableMetadata>();
    for (const r of rows) {
      let t = tables.get(r.table);
      if (!t) {
        t = { name: r.table, schema: r.schema, isView: r.table_type === "VIEW", isForeign: r.table_type === "FOREIGN", columns: [] };
        tables.set(r.table, t);
      }
      if (r.column) {
        t.columns.push({
          name: r.column,
          dataType: r.data_type ?? "",
          isNullable: r.is_nullable === "YES",
          hasDefaultValue: r.column_default !== null,
          isAutoIncrementing: (r.column_default ?? "").startsWith("nextval("),
        });
      }
    }
    return [...tables.values()];
  }

  async getMetadata(): Promise<{ tables: TableMetadata[] }> {
    return { tables: await this.getTables() };
  }
}

/** Human-readable location, with any password masked. */
export function describeDatabase(config: DatabaseConfig): string {
  if (config.driver === "sqlite") return `sqlite:${config.path}`;
  return config.connectionString.replace(/\/\/([^:@/]+):[^@/]+@/, "//$1:***@");
}
