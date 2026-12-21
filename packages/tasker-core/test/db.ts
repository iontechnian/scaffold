// Test database selection: every suite runs on Postgres (decisions.md D86; the PGlite spike in
// PLAT-14 kept Docker Postgres), each test in its own schema (via search_path), dropped afterwards.
// The server is SCAFFOLD_TEST_DATABASE_URL (the old TASKER_TEST_DATABASE_URL still works), else the
// sandbox's SANDBOX_POSTGRES_URL, else compose.test.yaml's (`docker compose -f compose.test.yaml up -d --wait`).
import { randomBytes } from "node:crypto";
import { readEnv } from "@scaffold/platform-core";
import { afterEach } from "vitest";

/** compose.test.yaml's database. */
export const COMPOSE_TEST_DATABASE_URL = "postgres://tasker:tasker@127.0.0.1:55432/tasker_test";

const PG_URL = readEnv("TEST_DATABASE_URL")?.trim() || process.env.SANDBOX_POSTGRES_URL?.trim() || COMPOSE_TEST_DATABASE_URL;

async function admin<T>(fn: (client: any) => Promise<T>): Promise<T> {
  const pg: any = await import("pg");
  const Client = pg.default?.Client ?? pg.Client;
  const client = new Client({ connectionString: PG_URL });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `Cannot reach the test database at ${PG_URL.replace(/\/\/([^:@/]+):[^@/]+@/, "//$1:***@")}: ${(err as Error).message}. ` +
        "Start it with `docker compose -f compose.test.yaml up -d --wait`, or set SCAFFOLD_TEST_DATABASE_URL to a Postgres database the tests may create schemas in.",
    );
  }
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Runs one statement as the test database's owner. */
export async function adminQuery(text: string): Promise<void> {
  await admin((c) => c.query(text));
}

/**
 * Returns a database URL for one test (a fresh schema) plus a cleanup function that drops it.
 * Several connections and processes may share the URL.
 */
export async function freshDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const schema = `t_${randomBytes(6).toString("hex")}`;
  await admin((c) => c.query(`create schema "${schema}"`));
  const url = new URL(PG_URL);
  url.searchParams.set("options", `-c search_path=${schema}`);
  return {
    url: url.toString(),
    drop: () => admin((c) => c.query(`drop schema "${schema}" cascade`)),
  };
}

const pendingDrops: (() => Promise<void>)[] = [];
// Registered when a test file imports this module, so it runs after the file's own afterEach hooks
// (vitest runs after-hooks in reverse order), once its handles are closed.
afterEach(async () => {
  while (pendingDrops.length) await pendingDrops.pop()!();
});

/**
 * A fresh schema's URL, dropped after the current test. Call it in a test or a `beforeEach`, not a
 * `beforeAll` (the schema would be gone after the first test); use `freshDatabase` there.
 */
export async function testDatabaseUrl(): Promise<string> {
  const db = await freshDatabase();
  pendingDrops.push(db.drop);
  return db.url;
}

/** The same as `freshDatabase`, kept for the tests that open one database from several connections. */
export const sharedTestDatabase = freshDatabase;
