// vitest global setup (the root vitest.config.mjs): one test run at a time on the test database
// (decisions.md D92, amending D91 (2)). Every package's run takes a Postgres advisory lock on the
// test database before its tests start and gives it back when they end, so two runs on one server
// (the runner's full check, an agent's `check.mjs --quick`, a bare `npm test`) never migrate their
// schemas at the same time, which timed out in RUN-21 (D91 (1)). Runs queue per package, so two
// checks interleave package by package rather than overlap. The lock lives on this run's own
// connection: a run that dies releases it with its connection. When the database can't be reached
// this does nothing, and the tests' own helper reports the error with its hint.
import pg from "pg";
import { maskedUrl, testDatabaseUrl } from "./test-database.mjs";

/** The advisory lock's key ("scaffold-test-run" as an int); the migrator's lock uses another. */
export const TEST_RUN_LOCK_KEY = 0x5c4ff01d;

export default async function setup() {
  const url = testDatabaseUrl();
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch {
    return;
  }
  const { rows } = await client.query("select pg_try_advisory_lock($1) as got", [TEST_RUN_LOCK_KEY]);
  if (!rows[0].got) {
    const started = Date.now();
    console.log(`Waiting for another test run on ${maskedUrl(url)} to finish (one at a time, decisions.md D92)...`);
    await client.query("select pg_advisory_lock($1)", [TEST_RUN_LOCK_KEY]);
    console.log(`Got the test database after ${Math.round((Date.now() - started) / 1000)} s.`);
  }
  return async () => {
    await client.query("select pg_advisory_unlock($1)", [TEST_RUN_LOCK_KEY]).catch(() => {});
    await client.end().catch(() => {});
  };
}
