import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { resolveDataDir } from "@scaffold/docs-core";
import { ScaffoldError, createDatabase, describeDatabase, platformMigrations, resolveDatabaseUrl } from "@scaffold/platform-core";
import { coreModules } from "../modules.js";
import { importSqlite, type ImportReport } from "./import-sqlite.js";
import { SqliteSource } from "./sqlite-source.js";

export const IMPORT_SQLITE_USAGE = `scaffold server import-sqlite <file> [--data-dir <dir>]

  Copies a scaffold SQLite database (from before scaffold became Postgres only) into the empty
  Postgres database SCAFFOLD_DATABASE_URL names, in one transaction, and prints the row counts of
  both per table. An empty database (no tables) is first migrated to the SQLite database's version;
  start the server afterwards and it runs the newer migrations. A target that has rows, or whose
  migrations differ from the SQLite database's, is refused.

  --data-dir <dir>  Also copy Docs' files from the old data dir (the SQLite file's directory, e.g.
                    ~/.scaffold/tasker, unless SCAFFOLD_DATA_DIR was set) into SCAFFOLD_DATA_DIR
                    (default ~/.scaffold/data).

  Stop every process using the SQLite file first. It is opened read-only and left as it is.
  (\`scaffold-server import-sqlite\` where the scaffold CLI isn't installed.)`;

/** `scaffold server import-sqlite ...` (scaffold-server's host command) (decisions.md D86 (5)): returns the exit code. */
export async function runImportSqliteCommand(argv: string[], out: (line: string) => void = console.log, err: (line: string) => void = console.error): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { "data-dir": { type: "string" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    err(`${(e as Error).message}\n\n${IMPORT_SQLITE_USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    out(IMPORT_SQLITE_USAGE);
    return 0;
  }
  if (positionals.length !== 1) {
    err(`Pass exactly one SQLite file.\n\n${IMPORT_SQLITE_USAGE}`);
    return 2;
  }
  const file = resolve(positionals[0]!);
  let source: SqliteSource | undefined;
  let target: Awaited<ReturnType<typeof createDatabase>> | undefined;
  try {
    const config = resolveDatabaseUrl();
    const dataDir = values["data-dir"] !== undefined ? { from: resolve(values["data-dir"]), to: resolveDataDir() } : undefined;
    source = await SqliteSource.open(file);
    target = await createDatabase(config);
    out(`Importing ${file} into ${describeDatabase(config)}${dataDir ? `, files from ${dataDir.from} into ${dataDir.to}` : ""}.`);
    const report = await importSqlite({ source, target, migrations: [{ name: "platform", migrations: platformMigrations }, ...coreModules], blobs: dataDir, log: out });
    printReport(report, out);
    return 0;
  } catch (e) {
    if (!(e instanceof ScaffoldError)) throw e;
    err(`${e.message}\n  ${e.hint}`);
    return 1;
  } finally {
    source?.close();
    await target?.destroy();
  }
}

function printReport(report: ImportReport, out: (line: string) => void): void {
  const width = Math.max(5, ...report.tables.map((t) => t.table.length));
  out("");
  out(`${"table".padEnd(width)}  ${"sqlite".padStart(8)}  ${"postgres".padStart(8)}`);
  for (const t of report.tables) out(`${t.table.padEnd(width)}  ${String(t.sqlite).padStart(8)}  ${String(t.postgres).padStart(8)}`);
  const rows = report.tables.reduce((n, t) => n + t.postgres, 0);
  out("");
  out(`Imported ${rows} rows in ${report.tables.length} tables; every count matches. Migrations: ${report.migrations}, the same on both sides.`);
  out("Start the server on this database next: it runs any newer migrations.");
}
