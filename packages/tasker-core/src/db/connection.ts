import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Kysely, PostgresDialect, SqliteDialect } from "kysely";
import type { DB } from "./schema.js";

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
  const value = (url ?? process.env.TASKER_DATABASE_URL ?? "").trim();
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
  throw new Error(
    `Unsupported TASKER_DATABASE_URL "${value}". Use "sqlite:<path>" or "postgres://user:pass@host/db".`,
  );
}

export async function createDatabase(config: DatabaseConfig): Promise<Kysely<DB>> {
  if (config.driver === "sqlite") {
    const { default: Database } = await import("better-sqlite3");
    if (config.path !== ":memory:") mkdirSync(dirname(config.path), { recursive: true });
    const sqlite = new Database(config.path);
    // WAL + busy timeout let several MCP servers and the web server share one file safely.
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("foreign_keys = ON");
    return new Kysely<DB>({ dialect: new SqliteDialect({ database: sqlite }) });
  }

  let pg: any;
  try {
    pg = await import("pg");
  } catch {
    throw new Error('Postgres support requires the "pg" package. Install it with: npm install pg');
  }
  const Pool = pg.default?.Pool ?? pg.Pool;
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: config.connectionString }) }),
  });
}

/** Human-readable location, with any password masked. */
export function describeDatabase(config: DatabaseConfig): string {
  if (config.driver === "sqlite") return `sqlite:${config.path}`;
  return config.connectionString.replace(/\/\/([^:@/]+):[^@/]+@/, "//$1:***@");
}
