// decisions.md D25: several processes (the HTTP server, stdio MCP servers, the admin CLI) may start
// together on one database and all migrate it. Each test opens two connections to one database (a
// SQLite file in a temp dir, or one Postgres schema) and migrates through both at once.
import { SelectQueryNode, type Kysely, type KyselyPlugin } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabase, migrateToLatest, platformMigrations, resolveDatabaseUrl, Scaffold, type MigrationSource } from "@scaffold/platform-core";
import { taskerModule } from "../src/index.js";
import { migrations as taskerMigrations } from "../src/db/migrations/index.js";
import { sharedTestDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const table = (name: string): MigrationSource["migrations"][string] => ({
  up: (d) => d.schema.createTable(name).addColumn("id", "text", (c) => c.primaryKey()).execute(),
});
const taskerOnly: MigrationSource[] = [
  { name: "platform", migrations: platformMigrations },
  { name: "tasker", migrations: taskerMigrations },
];
const notes: MigrationSource = { name: "notes", migrations: { "notes/0001_notes": table("notes") } };
const pins: MigrationSource = { name: "pins", migrations: { "pins/0001_pins": table("pins") } };
const full = [...taskerOnly, notes, pins];
const allNames = [...Object.keys(taskerMigrations), "notes/0001_notes", "pins/0001_pins"].sort();

async function database(): Promise<string> {
  const shared = await sharedTestDatabase();
  cleanups.push(shared.drop);
  return shared.url;
}

async function connect(url: string, plugin?: KyselyPlugin): Promise<Kysely<any>> {
  const db = await createDatabase<any>(resolveDatabaseUrl(url));
  cleanups.push(() => db.destroy());
  return plugin ? db.withPlugin(plugin) : db;
}

async function applied(db: Kysely<any>): Promise<string[]> {
  return (await db.selectFrom("tasker_migrations").select("name").execute()).map((r) => r.name as string).sort();
}

/**
 * Holds one connection right after `migrateToLatest` reads the applied names (its one-column
 * select on `tasker_migrations`; Kysely's own read selects two) until `until` settles, so the
 * other connection migrates in between. That is the interleaving that made a pass's list of applied
 * names stale. Only the first such read is held.
 */
function holdAfterFirstAppliedRead(until: Promise<unknown>): { plugin: KyselyPlugin; held: Promise<void> } {
  const reads = new WeakSet<object>();
  let holding = false;
  let markHeld!: () => void;
  const held = new Promise<void>((resolve) => (markHeld = resolve));
  const plugin: KyselyPlugin = {
    transformQuery({ node, queryId }) {
      if (SelectQueryNode.is(node) && node.selections?.length === 1 && JSON.stringify(node.from).includes('"tasker_migrations"')) reads.add(queryId);
      return node;
    },
    async transformResult({ queryId, result }) {
      if (!holding && reads.has(queryId)) {
        holding = true;
        markHeld();
        await until;
      }
      return result;
    },
  };
  return { plugin, held };
}

describe("concurrent migrations (D25)", () => {
  it("two connections with the same modules migrate a new database at once, repeatedly", async () => {
    for (let round = 0; round < 6; round++) {
      const url = await database();
      const [a, b] = [await connect(url), await connect(url)];
      await Promise.all([migrateToLatest(a, full), migrateToLatest(b, full)]);
      expect(await applied(a)).toEqual(allNames);
    }
  }, 30_000); // about half a second a round on Postgres

  it("succeeds when the other connection runs later passes between this one's read and its pass", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly); // partly migrated: notes and pins are pending
    let finishA!: () => void;
    const aDone = new Promise<void>((resolve) => (finishA = resolve));
    const { plugin, held } = holdAfterFirstAppliedRead(aDone);
    const b = migrateToLatest(await connect(url, plugin), full);
    await held; // B has read the applied names (Tasker's only) and waits
    await migrateToLatest(await connect(url), full).finally(finishA); // A applies notes/... and pins/...
    await b; // B's first pass now sees names it didn't read; it reads again and retries
    expect(await applied(await connect(url))).toEqual(allNames);
  });

  it("succeeds with different module sets, either way round", async () => {
    const url = await database();
    await migrateToLatest(await connect(url), taskerOnly);
    let finishA!: () => void;
    const aDone = new Promise<void>((resolve) => (finishA = resolve));
    const { plugin, held } = holdAfterFirstAppliedRead(aDone);
    const b = migrateToLatest(await connect(url, plugin), [...taskerOnly, pins]);
    await held;
    await migrateToLatest(await connect(url), [...taskerOnly, notes]).finally(finishA);
    await b;
    expect(await applied(await connect(url))).toEqual(allNames);
  });

  it("opens two Scaffolds on one new database at once", async () => {
    const url = await database();
    const opened = await Promise.all([
      Scaffold.open({ modules: [taskerModule], databaseUrl: url, actor: { id: "elly", kind: "human" } }),
      Scaffold.open({ modules: [taskerModule], databaseUrl: url, actor: { id: "builder", kind: "agent" } }),
    ]);
    for (const s of opened) cleanups.push(() => s.close());
    expect(await applied(opened[0].db)).toEqual(Object.keys(taskerMigrations).sort());
    await opened[1].services.spaces.createSpace({ name: "Website", key: "WEB" });
  });
});
