// The Postgres the test suites run on (decisions.md D86): SCAFFOLD_TEST_DATABASE_URL (the old
// TASKER_TEST_DATABASE_URL still works), else the sandbox's SANDBOX_POSTGRES_URL, else
// compose.test.yaml's. Shared by tasker-core/test/db.ts (one schema per test) and the test-run
// lock (test-run-lock.mjs, decisions.md D92).
import { readEnv } from "@scaffold/platform-core";

/** compose.test.yaml's database. */
export const COMPOSE_TEST_DATABASE_URL = "postgres://tasker:tasker@127.0.0.1:55432/tasker_test";

export function testDatabaseUrl() {
  return readEnv("TEST_DATABASE_URL")?.trim() || process.env.SANDBOX_POSTGRES_URL?.trim() || COMPOSE_TEST_DATABASE_URL;
}

/** The URL with any password masked, for messages. */
export function maskedUrl(url) {
  return url.replace(/\/\/([^:@/]+):[^@/]+@/, "//$1:***@");
}
