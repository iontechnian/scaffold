import { test } from "node:test";
import assert from "node:assert/strict";
import { linksTask, withTaskLine } from "../lib/pr-body.mjs";

test("a body that names the task after a linking keyword is kept", () => {
  assert.ok(linksTask("Summary\n\nTask: RUN-2\n", "RUN-2"));
  assert.ok(linksTask("- Closes RUN-2", "RUN-2"));
  assert.ok(linksTask("Tasks: RUN-1, RUN-2", "RUN-2"));
  assert.ok(linksTask("Fixes #88 and RUN-2", "RUN-2"));
  assert.ok(linksTask("Closes (RUN-2)", "RUN-2"));
  assert.ok(linksTask("resolves task://run-02", "RUN-2"));
  assert.equal(withTaskLine("Body\n\nResolves RUN-2", "RUN-2"), "Body\n\nResolves RUN-2");
});

test("other mentions get a Task: line", () => {
  assert.ok(!linksTask("Builds on RUN-2's scripts", "RUN-2"));
  assert.ok(!linksTask("Task: RUN-20", "RUN-2"));
  assert.ok(!linksTask("Fixes TASKER-9 (follow-up to RUN-2)", "RUN-2"));
  assert.ok(!linksTask("Fixes TASKER-9. See RUN-2", "RUN-2"));
  assert.ok(!linksTask("Task: RUN-2-x", "RUN-2"));
  // Only github-core's separators may sit between the keyword and the ref, and the keyword is a word.
  assert.ok(!linksTask("Fixes the bug behind RUN-2", "RUN-2"));
  assert.ok(!linksTask("Closest to RUN-2", "RUN-2"));
  assert.ok(!linksTask("Fixes TASKER-9, see RUN-2", "RUN-2"));
  assert.equal(withTaskLine("Summary\n", "RUN-2"), "Summary\n\nTask: RUN-2");
});
