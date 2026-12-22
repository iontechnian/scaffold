import { Kysely, PostgresDialect, sql } from "kysely";
import type { DatabaseIntrospector, SchemaMetadata, TableMetadata } from "kysely";
import pg from "pg";
import { envName, readEnv } from "../shared/env.js";
import { ScaffoldError } from "../shared/errors.js";
import type { PlatformDB } from "./schema.js";

/**
 * Storage is Postgres only (decisions.md D86), selected by a single URL:
 *   postgres://user:pass@host:5432/dbname   (or postgresql://...)
 * A `sqlite:` URL from before D86 is refused with a hint naming the importer.
 */
export interface DatabaseConfig {
  driver: "postgres";
  connectionString: string;
}

export function resolveDatabaseUrl(url?: string): DatabaseConfig {
  const value = (url ?? readEnv("DATABASE_URL") ?? "").trim();
  const source = url !== undefined ? "The database URL" : envName("DATABASE_URL");
  if (value.startsWith("postgres://") || value.startsWith("postgresql://")) {
    return { driver: "postgres", connectionString: value };
  }
  if (!value) {
    throw new ScaffoldError(
      "VALIDATION",
      `${source} is not set. scaffold needs a Postgres database.`,
      `Set ${envName("DATABASE_URL")} to postgres://user:pass@host:5432/db (compose.yaml starts one beside the server), then start again.`,
    );
  }
  if (value.startsWith("sqlite:")) {
    throw new ScaffoldError(
      "VALIDATION",
      `${source} "${value}" is a SQLite database; scaffold supports only Postgres now (decisions.md D86).`,
      `Point ${envName("DATABASE_URL")} at a Postgres database (postgres://user:pass@host:5432/db). To keep this SQLite database's data, copy it into an empty Postgres one with \`scaffold-server import-sqlite <file>\` (the README has the steps).`,
    );
  }
  throw new ScaffoldError(
    "VALIDATION",
    `${source} "${value}" is not a Postgres URL.`,
    `Use postgres://user:pass@host:5432/db (or postgresql://...) in ${envName("DATABASE_URL")}.`,
  );
}

/**
 * Opens a connection pool. `D` is the database type the caller sees: the composed set of modules
 * (`Scaffold.open`) or one module's `DB`; it doesn't change what is opened.
 */
export async function createDatabase<D extends PlatformDB = PlatformDB>(config: DatabaseConfig): Promise<Kysely<D>> {
  return new Kysely<D>({
    dialect: new CurrentSchemaPostgresDialect({ pool: new pg.Pool({ connectionString: config.connectionString }) }),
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
  return config.connectionString.replace(/\/\/([^:@/]+):[^@/]+@/, "//$1:***@");
}
