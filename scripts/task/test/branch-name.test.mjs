import { test } from "node:test";
import assert from "node:assert/strict";
import { branchName, isRef, isTaskBranch, slugify } from "../lib/branch-name.mjs";

test("slugify keeps whole words up to about 40 characters", () => {
  assert.equal(slugify("Task scripts: start, check and ship a task without spending agent turns"), "task-scripts-start-check-and-ship-a-task");
  assert.equal(slugify("Folders between Space and List"), "folders-between-space-and-list");
  assert.equal(slugify("Ünïcode & symbols!"), "unicode-symbols");
  assert.equal(slugify("x".repeat(60)).length, 40);
});

test("branchName and refs", () => {
  assert.equal(branchName("TASKER-15", "Folders between Space and List"), "TASKER-15-folders-between-space-and-list");
  assert.equal(branchName("RUN-2", "!!!"), null);
  assert.ok(isRef("RUN-2") && isRef("GH2-10") && !isRef("run-2") && !isRef("RUN") && !isRef("RUN-2-x"));
  assert.ok(isTaskBranch("RUN-2", "RUN-2-task") && !isTaskBranch("RUN-2", "RUN-20-other"));
});
