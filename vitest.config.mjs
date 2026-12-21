// The vitest config every workspace's suite runs with (`vitest run --config ../../vitest.config.mjs`
// in each package's `test` script; storybook keeps its own).
//
// Every suite runs on Postgres (decisions.md D86; see tasker-core/test/db.ts): each integration test
// migrates a fresh schema on a shared server, which under load (another check, concurrent runs in
// the sandbox) outlasts vitest's 5 s default, so tests and hooks get 30 s.
//
// Docs' data dir defaults to ~/.scaffold/data, so the suite points it at a temp dir instead: a test
// that stores files without its own SCAFFOLD_DATA_DIR never writes into the home directory. Child
// processes that inherit the environment get it too.
//
// Each package's run holds the test-run lock while its tests run (scripts/test/test-run-lock.mjs,
// decisions.md D92): one run at a time on the test database, whoever started it.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export default {
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: { SCAFFOLD_DATA_DIR: join(tmpdir(), "scaffold-test-data") },
    globalSetup: [fileURLToPath(new URL("./scripts/test/test-run-lock.mjs", import.meta.url))],
  },
};
