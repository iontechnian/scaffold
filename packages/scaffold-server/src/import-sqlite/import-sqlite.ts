import { sql, type Kysely, type Transaction } from "kysely";
import { ScaffoldError, migrateToLatest, type MigrationSource } from "@scaffold/platform-core";
import { copyBlobs, type BlobCopyReport } from "./copy-blobs.js";
import { MIGRATION_TABLES, type SqliteSource } from "./sqlite-source.js";

export interface ImportSqliteOptions {
  source: SqliteSource;
  /** The Postgres target, in its working schema (`createDatabase`). */
  target: Kysely<any>;
  /** This build's migrations: the platform's, then every loaded module's (what `Scaffold.open` runs). */
  migrations: readonly MigrationSource[];
  /** Also copy Docs' blob store from the old data dir into the new one. */
  blobs?: { from: string; to: string };
  log?: (line: string) => void;
}

export interface TableCount {
  table: string;
  sqlite: number;
  postgres: number;
}

export interface ImportReport {
  /** Whether the target was empty and the importer migrated it to the source's migrations first. */
  migrated: boolean;
  migrations: number;
  tables: TableCount[];
  blobs?: BlobCopyReport;
}

/** Rows per insert stay under Postgres's 65535 bind parameters. */
const MAX_PARAMS = 30_000;

/**
 * Copies a SQLite database from before decisions.md D86 into Postgres (instance.md §1, D86 (5)).
 *
 * The target is an empty database: one with no tables, which this migrates to exactly the
 * migrations the source records (so the server's next start runs the rest on the copied data),
 * or one already migrated to that same set. Refused otherwise: a source recording a migration this
 * build doesn't know, a target whose applied migrations differ, tables or columns that differ, or
 * a target table that has rows. Then, with `blobs`, it copies the blob store (idempotent, before
 * the rows, so a failed import leaves no rows behind and can be run again). Every table's rows go
 * across in one transaction, with the foreign keys deferred to its end, since the tables and a
 * table's own rows (subtasks, child docs) arrive in no particular order. The row counts of both
 * sides are compared per table inside that transaction; a mismatch rolls it all back.
 */
export async function importSqlite(opts: ImportSqliteOptions): Promise<ImportReport> {
  const { source, target } = opts;
  const log = opts.log ?? (() => {});
  const applied = source.appliedMigrations();
  const known = new Set(opts.migrations.flatMap((s) => Object.keys(s.migrations)));
  const unknown = applied.filter((name) => !known.has(name));
  if (unknown.length) {
    throw new ScaffoldError(
      "CONFLICT",
      `${source.file} records migration${unknown.length > 1 ? "s" : ""} this build doesn't define: ${unknown.join(", ")}.`,
      "It was written by a build this one doesn't know (newer, or another fork). Import it with a build that has those migrations.",
      { unknown },
    );
  }

  let migrated = false;
  if ((await targetTables(target)).size === 0) {
    const wanted = new Set(applied);
    const subset = opts.migrations.map((s) => ({ name: s.name, migrations: Object.fromEntries(Object.entries(s.migrations).filter(([name]) => wanted.has(name))) }));
    await migrateToLatest(target, subset);
    migrated = true;
    log(`The target was empty: migrated it to the source's ${applied.length} migrations.`);
  }
  await checkTargetMigrations(target, applied);

  const tables = await checkTables(source, target);
  const nonEmpty: string[] = [];
  for (const t of tables) if ((await countRows(target, t.name)) > 0) nonEmpty.push(t.name);
  if (nonEmpty.length) {
    throw new ScaffoldError(
      "CONFLICT",
      `The target database already has rows (in ${nonEmpty.join(", ")}).`,
      "Import into an empty Postgres database (or schema), e.g. a new one with no tables; the importer never merges into existing data.",
      { tables: nonEmpty },
    );
  }

  let blobs: BlobCopyReport | undefined;
  if (opts.blobs) {
    blobs = await copyBlobs(opts.blobs.from, opts.blobs.to, source.readyBlobHashes());
    log(`Blob store: copied ${blobs.copied} file${blobs.copied === 1 ? "" : "s"} into ${opts.blobs.to}${blobs.present ? `, ${blobs.present} already there` : ""}.`);
    if (blobs.missing.length) log(`  ${blobs.missing.length} ready asset file${blobs.missing.length === 1 ? " is" : "s are"} missing or damaged in both stores: ${blobs.missing.join(", ")}`);
  }

  const counts = await target.transaction().execute(async (trx) => {
    const deferred = await deferForeignKeys(trx);
    for (const t of tables) await copyTable(trx, source, t);
    try {
      await sql`set constraints all immediate`.execute(trx);
    } catch (err) {
      throw new ScaffoldError(
        "CONFLICT",
        `The copied rows break a foreign key: ${(err as Error).message}`,
        "Nothing was imported. The SQLite database has rows that point at missing ones (it may have run without foreign key checks); fix or delete them in a copy of the file, then import again.",
      );
    }
    for (const fk of deferred) await sql`alter table ${sql.id(fk.table)} alter constraint ${sql.id(fk.name)} not deferrable`.execute(trx);
    const out: TableCount[] = [];
    for (const t of tables) out.push({ table: t.name, sqlite: source.count(t.name), postgres: await countRows(trx, t.name) });
    const wrong = out.filter((c) => c.sqlite !== c.postgres);
    if (wrong.length) {
      throw new ScaffoldError(
        "CONFLICT",
        `Row counts differ after the copy: ${wrong.map((c) => `${c.table} (SQLite ${c.sqlite}, Postgres ${c.postgres})`).join(", ")}.`,
        "Nothing was imported (the transaction was rolled back). Stop every process using the SQLite file so it doesn't change during the import, then run it again.",
        { tables: wrong },
      );
    }
    return out;
  });
  return { migrated, migrations: applied.length, tables: counts, blobs };
}

interface TargetTable {
  name: string;
  columns: string[];
  /** Postgres data type per column, for the few values SQLite stores differently (booleans). */
  types: Map<string, string>;
}

/** Base tables of the target's working schema, with their columns in order. */
async function targetTables(db: Kysely<any>): Promise<Map<string, TargetTable>> {
  const { rows } = await sql<{ table: string; column: string | null; type: string | null }>`
    select t.table_name as table, c.column_name as column, c.data_type as type
    from information_schema.tables t
    left join information_schema.columns c on c.table_schema = t.table_schema and c.table_name = t.table_name
    where t.table_schema = current_schema() and t.table_type = 'BASE TABLE'
    order by t.table_name, c.ordinal_position`.execute(db);
  const out = new Map<string, TargetTable>();
  for (const r of rows) {
    let t = out.get(r.table);
    if (!t) out.set(r.table, (t = { name: r.table, columns: [], types: new Map() }));
    if (r.column) {
      t.columns.push(r.column);
      t.types.set(r.column, r.type ?? "");
    }
  }
  return out;
}

async function checkTargetMigrations(db: Kysely<any>, applied: readonly string[]): Promise<void> {
  const tables = await targetTables(db);
  if (!tables.has("tasker_migrations")) {
    throw new ScaffoldError(
      "CONFLICT",
      `The target database has tables (${[...tables.keys()].slice(0, 5).join(", ")}${tables.size > 5 ? ", ..." : ""}) but no tasker_migrations table, so it isn't a scaffold database.`,
      "Import into an empty Postgres database (or schema): the importer migrates it to the SQLite database's version itself.",
    );
  }
  const rows = await db.selectFrom("tasker_migrations").select("name").execute();
  const there = new Set(rows.map((r) => r.name as string));
  const wanted = new Set(applied);
  const missing = applied.filter((n) => !there.has(n));
  const extra = [...there].filter((n) => !wanted.has(n)).sort();
  if (missing.length || extra.length) {
    throw new ScaffoldError(
      "CONFLICT",
      `The target's applied migrations don't match the SQLite database's:${missing.length ? ` missing ${missing.join(", ")};` : ""}${extra.length ? ` not in the SQLite database ${extra.join(", ")};` : ""}`.replace(/;$/, "."),
      "Import into an empty Postgres database with no tables (don't start the server on it first): the importer migrates it to the SQLite database's version, and the server's next start runs the newer migrations on the copied data.",
      { missing, extra },
    );
  }
}

/** The tables to copy (every one but the migrator's), checked to have the same columns on both sides. */
async function checkTables(source: SqliteSource, db: Kysely<any>): Promise<TargetTable[]> {
  const target = await targetTables(db);
  const fromSqlite = source.tables().filter((t) => !MIGRATION_TABLES.has(t));
  const toPostgres = [...target.keys()].filter((t) => !MIGRATION_TABLES.has(t));
  const onlySqlite = fromSqlite.filter((t) => !target.has(t));
  const onlyPostgres = toPostgres.filter((t) => !fromSqlite.includes(t));
  const columns: string[] = [];
  for (const name of fromSqlite) {
    const t = target.get(name);
    if (!t) continue;
    const a = new Set(source.columns(name));
    const b = new Set(t.columns);
    const diff = [...[...a].filter((c) => !b.has(c)).map((c) => `${name}.${c} only in SQLite`), ...[...b].filter((c) => !a.has(c)).map((c) => `${name}.${c} only in Postgres`)];
    columns.push(...diff);
  }
  if (onlySqlite.length || onlyPostgres.length || columns.length) {
    const parts = [
      onlySqlite.length ? `tables only in SQLite: ${onlySqlite.join(", ")}` : "",
      onlyPostgres.length ? `tables only in Postgres: ${onlyPostgres.join(", ")}` : "",
      columns.length ? `columns: ${columns.join(", ")}` : "",
    ].filter(Boolean);
    throw new ScaffoldError(
      "CONFLICT",
      `The SQLite and Postgres schemas differ although their migrations match (${parts.join("; ")}).`,
      "Something changed one of the schemas outside the migrations. Nothing was imported; compare the two by hand before going on.",
      { only_sqlite: onlySqlite, only_postgres: onlyPostgres, columns },
    );
  }
  return toPostgres.sort().map((name) => target.get(name)!);
}

async function countRows(db: Kysely<any>, table: string): Promise<number> {
  const row = await db.selectFrom(table).select(sql<string>`count(*)`.as("n")).executeTakeFirstOrThrow();
  return Number(row.n);
}

interface ForeignKey {
  table: string;
  name: string;
}

/** Makes every foreign key of the working schema deferrable and defers it, so rows may arrive in any order. */
async function deferForeignKeys(trx: Transaction<any>): Promise<ForeignKey[]> {
  const { rows } = await sql<ForeignKey>`
    select c.relname as table, k.conname as name
    from pg_constraint k join pg_class c on c.oid = k.conrelid
    where k.contype = 'f' and not k.condeferrable and k.connamespace = current_schema()::regnamespace
    order by c.relname, k.conname`.execute(trx);
  for (const fk of rows) await sql`alter table ${sql.id(fk.table)} alter constraint ${sql.id(fk.name)} deferrable initially deferred`.execute(trx);
  await sql`set constraints all deferred`.execute(trx);
  return rows;
}

async function copyTable(trx: Transaction<any>, source: SqliteSource, table: TargetTable): Promise<void> {
  const rows = source.rows(table.name, table.columns);
  const booleans = table.columns.filter((c) => table.types.get(c) === "boolean");
  for (const row of rows) for (const c of booleans) if (typeof row[c] === "number") row[c] = row[c] !== 0;
  const batch = Math.max(1, Math.floor(MAX_PARAMS / Math.max(1, table.columns.length)));
  for (let i = 0; i < rows.length; i += batch) await trx.insertInto(table.name).values(rows.slice(i, i + batch)).execute();
}
