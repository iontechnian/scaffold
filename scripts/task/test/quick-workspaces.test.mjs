import { test } from "node:test";
import assert from "node:assert/strict";
import { quickWorkspaces } from "../lib/quick-workspaces.mjs";

const WS = ["packages/platform-core", "packages/runner-core", "packages/runner-mcp", "packages/scaffold-runner"];

test("only the workspaces holding a changed file, in the workspaces' order", () => {
  assert.deepEqual(quickWorkspaces(WS, ["packages/scaffold-runner/src/a.ts", "docs/x.md", "packages/runner-core/test/b.ts"]), [
    "packages/runner-core",
    "packages/scaffold-runner",
  ]);
  // A prefix of another workspace's name doesn't count as inside it.
  assert.deepEqual(quickWorkspaces(WS, ["packages/runner-core-extra/a.ts"]), []);
  assert.deepEqual(quickWorkspaces(WS, ["packages\\runner-mcp\\src\\a.ts"]), ["packages/runner-mcp"]);
});

test("nothing in a workspace tests nothing; unknown changes test everything", () => {
  assert.deepEqual(quickWorkspaces(WS, ["docs/suite/runner.md", "CLAUDE.md"]), []);
  assert.deepEqual(quickWorkspaces(WS, null), WS);
});
