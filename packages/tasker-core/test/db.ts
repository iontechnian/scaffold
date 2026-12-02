// Test database selection. Default: a fresh in-memory SQLite DB per test.
// Set SCAFFOLD_TEST_DATABASE_URL=postgres://... (the old TASKER_TEST_DATABASE_URL still works) to run the same suite against Postgres:
// each test gets its own schema (via search_path), dropped again afterwards.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readEnv } from "@scaffold/platform-core";

const PG_URL = readEnv("TEST_DATABASE_URL")?.trim();
export const testDialect = PG_URL ? "postgres" : "sqlite";

async function admin<T>(fn: (client: any) => Promise<T>): Promise<T> {
  const pg: any = await import("pg");
  const Client = pg.default?.Client ?? pg.Client;
  const client = new Client({ connectionString: PG_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Runs one statement as the test database's owner (Postgres only). */
export async function adminQuery(text: string): Promise<void> {
  await admin((c) => c.query(text));
}

/** Returns a database URL for one test plus a cleanup function. */
export async function freshDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  if (!PG_URL) return { url: "sqlite::memory:", drop: async () => {} };
  const schema = `t_${randomBytes(6).toString("hex")}`;
  await admin((c) => c.query(`create schema "${schema}"`));
  const url = new URL(PG_URL);
  url.searchParams.set("options", `-c search_path=${schema}`);
  return {
    url: url.toString(),
    drop: () => admin((c) => c.query(`drop schema "${schema}" cascade`)),
  };
}

/**
 * A database URL that several connections can share, plus a cleanup function: a fresh Postgres
 * schema, or (unlike `freshDatabase`) a SQLite file in a temp directory rather than `:memory:`.
 */
export async function sharedTestDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  if (PG_URL) return freshDatabase();
  const dir = mkdtempSync(join(tmpdir(), "scaffold-test-"));
  return { url: `sqlite:${join(dir, "shared.db")}`, drop: async () => rmSync(dir, { recursive: true, force: true }) };
}
