import { test } from "node:test";
import assert from "node:assert/strict";
import { planStart } from "../lib/start-plan.mjs";

const B = "RUN-2-task-scripts";
const base = { ref: "RUN-2", followUp: false, branch: B, conflictOk: false, worktreeExists: false, local: [], remote: [], prs: {}, ahead: {} };
const pr = (state, extra = {}) => ({ number: 7, state, url: "u", mergeable: "MERGEABLE", ...extra });
const plan = (f) => planStart({ ...base, ...f });

test("first build", () => {
  assert.deepEqual(plan({}), { mode: "first", branch: B });
  assert.match(plan({ branch: null }).usage, /--title/);
  assert.match(plan({ worktreeExists: true }).stop, /already exists/);
  assert.match(plan({ remote: [B] }).stop, /no PR: an earlier run stopped/);
  assert.match(plan({ local: [B] }).stop, /no PR/);
  assert.match(plan({ remote: [B], prs: { [B]: [pr("OPEN")] } }).stop, /rerun with --follow-up/);
  assert.match(plan({ remote: [B], prs: { [B]: [pr("MERGED")] } }).stop, /#7 .* is merged/);
  // The branch was deleted after the merge; the PR was found by its title.
  assert.match(plan({ prs: { [B]: [pr("MERGED")] } }).stop, /is merged/);
});

test("follow-up build", () => {
  const f = { followUp: true, branch: null, remote: [B], prs: { [B]: [pr("OPEN")] } };
  assert.deepEqual(plan(f), { mode: "follow-up", branch: B, pr: { ...pr("OPEN"), branch: B }, local: "create" });
  assert.equal(plan({ ...f, local: [B], ahead: { [B]: 0 } }).local, "reset");
  assert.match(plan({ ...f, local: [B], ahead: { [B]: 2 } }).stop, /2 commit\(s\) origin doesn't/);
  assert.match(plan({ ...f, prs: {} }).stop, /no open PR/);
  assert.match(plan({ ...f, prs: { [B]: [pr("CLOSED")] } }).stop, /is closed/);
  assert.match(plan({ ...f, remote: [], local: [B], prs: { [B]: [pr("OPEN")] } }).stop, /isn't on origin/);
  const conflicting = { ...f, prs: { [B]: [pr("OPEN", { mergeable: "CONFLICTING" })] } };
  assert.match(plan(conflicting).stop, /conflicts with main/);
  assert.equal(plan({ ...conflicting, conflictOk: true }).mode, "follow-up");
  const two = { ...f, remote: [B, `${B}-2`], prs: { [B]: [pr("OPEN")], [`${B}-2`]: [pr("OPEN", { number: 8 })] } };
  assert.match(plan(two).stop, /several open PRs/);
});

test("a PR found by title on another branch, or a fork's, only ever stops", () => {
  const other = { prs: { "fix-login": [pr("OPEN")] } };
  assert.match(plan(other).stop, /PR #7 for RUN-2 is on fix-login, not a RUN-2-\.\.\. branch of this repo/);
  assert.match(plan({ ...other, followUp: true, branch: null }).stop, /is on fix-login, not a RUN-2-/);
  const fork = { followUp: true, branch: null, remote: [B], prs: { [B]: [pr("OPEN", { isCrossRepository: true })] } };
  assert.match(plan(fork).stop, /is on a fork's branch RUN-2-task-scripts/);
  // A finished one stops as before, whatever its branch.
  assert.match(plan({ prs: { "fix-login": [pr("MERGED")] } }).stop, /\(fix-login\) is merged/);
});
