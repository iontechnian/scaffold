import { ScaffoldError, resolveDatabaseUrl } from "@scaffold/platform-core";

/**
 * Checks `SCAFFOLD_DATABASE_URL` before anything else starts, so a missing URL, or a `sqlite:` one
 * from before scaffold became Postgres only (decisions.md D86), stops the process with the message
 * and its hint (which names `scaffold-server import-sqlite`) instead of a stack trace.
 */
export function checkStartupDatabaseUrl(): void {
  try {
    resolveDatabaseUrl();
  } catch (err) {
    if (!(err instanceof ScaffoldError)) throw err;
    console.error(`${err.message}\n  ${err.hint}`);
    process.exit(1);
  }
}
