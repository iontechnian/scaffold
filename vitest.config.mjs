// The vitest config every workspace's suite runs with (`vitest run --config ../../vitest.config.mjs`
// in each package's `test` script; storybook keeps its own).
//
// On Postgres (SCAFFOLD_TEST_DATABASE_URL set) every integration test migrates a fresh schema on a
// shared server, which under load (another check, concurrent runs in the sandbox) outlasts vitest's
// 5 s default, so tests and hooks get 30 s there. SQLite keeps the default, so a hang shows fast.
import { readEnv } from "@scaffold/platform-core";

const postgres = Boolean(readEnv("TEST_DATABASE_URL")?.trim());

export default {
  test: postgres ? { testTimeout: 30_000, hookTimeout: 30_000 } : {},
};
