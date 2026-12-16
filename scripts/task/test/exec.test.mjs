import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnPlan } from "../lib/exec.mjs";
import { isInside } from "../lib/repo.mjs";

test("npm and npx go through the shell as one command line on Windows only", () => {
  assert.deepEqual(spawnPlan("npm", ["run", "build"], "linux"), { file: "npm", args: ["run", "build"], shell: false });
  assert.deepEqual(spawnPlan("git", ["status"], "win32"), { file: "git", args: ["status"], shell: false });
  assert.deepEqual(spawnPlan("npm", ["run", "build-storybook", "-w", "@scaffold/storybook"], "win32"), {
    file: "npm.cmd run build-storybook -w @scaffold/storybook",
    args: null,
    shell: true,
  });
  assert.throws(() => spawnPlan("npx", ["a b"], "win32"), /isn't a plain word/);
});

test("ship's inside-the-worktree check, on POSIX and Windows paths", () => {
  assert.ok(isInside("/r/.worktrees/RUN-2", "/r/.worktrees/RUN-2", path.posix));
  assert.ok(isInside("/r/.worktrees/RUN-2", "/r/.worktrees/RUN-2/packages/x", path.posix));
  assert.ok(!isInside("/r/.worktrees/RUN-2", "/r", path.posix));
  assert.ok(!isInside("/r/.worktrees/RUN-2", "/r/.worktrees/RUN-20", path.posix));
  assert.ok(isInside("C:\\r\\.worktrees\\RUN-2", "c:\\r\\.worktrees\\RUN-2\\scripts", path.win32));
  assert.ok(!isInside("C:\\r\\.worktrees\\RUN-2", "C:\\r", path.win32));
  assert.ok(!isInside("C:\\r\\.worktrees\\RUN-2", "D:\\r\\.worktrees\\RUN-2", path.win32));
});
