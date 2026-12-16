import { test } from "node:test";
import assert from "node:assert/strict";
import { failureReport, testCounts } from "../lib/vitest-summary.mjs";

const FAILED = `
 RUN  v5.1.0 /repo/packages/platform-mcp

 ❯ test/zz-fail.test.ts (2 tests | 1 failed) 10ms
   × boom 8ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/zz-fail.test.ts > boom
AssertionError: expected 1 to be 2 // Object.is equality

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed | 2 passed (3)
      Tests  1 failed | 18 passed (19)
   Start at  05:12:42
`;

test("counts and the failure report", () => {
  assert.deepEqual(testCounts(FAILED), { passed: 18, failed: 1 });
  const report = failureReport(FAILED);
  assert.match(report, /^⎯+ Failed Tests 1/);
  assert.match(report, /AssertionError/);
  assert.doesNotMatch(report, /Test Files|RUN {2}v5/);
});

test("a passing run and a crash", () => {
  assert.deepEqual(testCounts("\n Test Files  2 passed (2)\n      Tests  17 passed (17)\n"), { passed: 17, failed: 0 });
  assert.equal(testCounts("Error: Cannot find module"), null);
  assert.equal(failureReport("Error: Cannot find module"), null);
});
