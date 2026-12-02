// Run by concurrent-migrations.test.ts in a child process (through tsx), so two migrations of one
// database run in separate processes, as the HTTP server and a stdio MCP server do. In one process,
// better-sqlite3's synchronous busy wait on one connection would stall the other connection that
// holds the lock (decisions.md D25).
//   migrate-child.ts <database url> migrate <source>...   tasker's sources plus "notes"/"pins"
//   migrate-child.ts <database url> open <actor id>       Scaffold.open with taskerModule
import { createDatabase, migrateToLatest, platformMigrations, resolveDatabaseUrl, Scaffold, type MigrationSource } from "@scaffold/platform-core";
import { taskerModule } from "../src/index.js";
import { migrations as taskerMigrations } from "../src/db/migrations/index.js";

const table = (name: string): MigrationSource["migrations"][string] => ({
  up: (d) => d.schema.createTable(name).addColumn("id", "text", (c) => c.primaryKey()).execute(),
});
const sources: Record<string, MigrationSource> = {
  platform: { name: "platform", migrations: platformMigrations },
  tasker: { name: "tasker", migrations: taskerMigrations },
  notes: { name: "notes", migrations: { "notes/0001_notes": table("notes") } },
  pins: { name: "pins", migrations: { "pins/0001_pins": table("pins") } },
};

const [url, mode, ...args] = process.argv.slice(2);
if (mode === "migrate") {
  const db = await createDatabase<any>(resolveDatabaseUrl(url));
  try {
    await migrateToLatest(db, ["platform", "tasker", ...args].map((n) => sources[n]!));
  } finally {
    await db.destroy();
  }
} else if (mode === "open") {
  const scaffold = await Scaffold.open({ modules: [taskerModule], databaseUrl: url, actor: { id: args[0]!, kind: "agent" } });
  await scaffold.close();
} else {
  throw new Error(`Unknown mode "${mode}"`);
}
