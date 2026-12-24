import { parseArgs } from "node:util";
import { ScaffoldError, legacyEnvNotice } from "@scaffold/platform-core";
import type { HostIo } from "./host-io.js";
import { runInit } from "./init.js";
import { runMigrate } from "./migrate.js";
import { runResetAdmin } from "./reset-admin.js";

export const HOST_USAGE = `scaffold-server: the scaffold server and its host commands (run as \`scaffold server ...\`)

  scaffold-server [start]                    Start the server (web UI, /api and /mcp)
  scaffold-server init --admin <username> [--name "Display Name"]
      Set up a new instance: migrate the database, create its first admin user (the password is
      asked for, or read from stdin's first line) and print an admin token for \`scaffold login <url> --token\`.
  scaffold-server migrate                    Bring the database up to date and stop
  scaffold-server reset-admin <username>     Break the glass: a new password for the user, the
      admin role, enabled again (created if missing), and a new admin token for the CLI
  scaffold-server import-sqlite <file> [--data-dir <dir>]
      Copy a SQLite database from before scaffold became Postgres only into an empty one

These run beside the database: they read SCAFFOLD_DATABASE_URL and need no token. Everything else
goes over HTTP with the scaffold CLI (\`scaffold login <url>\`, then \`scaffold token ...\`, \`scaffold user ...\`).`;

/** Runs a host command (decisions.md D89 (3)) and returns its exit code. */
export async function runHostCommand(argv: string[], io: HostIo): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "import-sqlite") {
    // Its own module, the only code that loads better-sqlite3 (an optional dependency).
    const { runImportSqliteCommand } = await import("../import-sqlite/command.js");
    return runImportSqliteCommand(rest, io.out, io.err);
  }
  if (command === "help" || command === "--help" || command === "-h") {
    io.out(HOST_USAGE);
    return 0;
  }
  let parsed;
  try {
    parsed = parseArgs({ args: rest, allowPositionals: true, options: { admin: { type: "string" }, name: { type: "string" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${HOST_USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    io.out(HOST_USAGE);
    return 0;
  }
  try {
    if (command === "init" && positionals.length === 0) await runInit(io, { admin: values.admin, name: values.name });
    else if (command === "migrate" && positionals.length === 0) await runMigrate(io);
    else if (command === "reset-admin" && positionals.length === 1) await runResetAdmin(io, positionals[0]!);
    else {
      io.err(HOST_USAGE);
      return 2;
    }
    const deprecated = legacyEnvNotice();
    if (deprecated) io.err(deprecated);
    return 0;
  } catch (e) {
    if (!(e instanceof ScaffoldError)) throw e;
    io.err(`${e.message}${e.hint ? `\n  ${e.hint}` : ""}`);
    return 1;
  }
}
