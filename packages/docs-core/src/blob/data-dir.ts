import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ScaffoldError, envName, readEnv, type DatabaseConfig } from "@scaffold/platform-core";

/**
 * Where Docs keeps its files (docs/suite/docs.md §3): `SCAFFOLD_DATA_DIR` when set (a leading `~`
 * is the home directory), otherwise the directory of the SQLite file (`~/.scaffold/tasker/` by
 * default; `/data` in the Docker image). Null for an in-memory SQLite database without
 * `SCAFFOLD_DATA_DIR`: nothing there outlives the process, so neither do its files.
 *
 * A Postgres database has no file to sit next to, so it needs `SCAFFOLD_DATA_DIR`: without it this
 * throws a `VALIDATION` error saying so. The server calls this at startup to fail early; the docs
 * module defers the same error to the first file operation (`docsRoot`), so a process that never
 * stores files (scaffold-admin, the test suite on Postgres) doesn't need the variable.
 */
export function resolveDataDir(database: DatabaseConfig, env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = readEnv("DATA_DIR", env)?.trim();
  if (configured) return resolve(configured.startsWith("~") ? join(homedir(), configured.slice(1)) : configured);
  if (database.driver === "sqlite") return database.path === ":memory:" ? null : dirname(database.path);
  throw new ScaffoldError(
    "VALIDATION",
    `${envName("DATA_DIR", env)} is not set. With a Postgres database, Docs needs a directory for its files.`,
    `Set ${envName("DATA_DIR", env)} to a writable directory that every server process shares (in Docker, a volume such as /data), then restart.`,
  );
}
