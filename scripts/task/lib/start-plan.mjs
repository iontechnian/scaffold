// What `start` should do, worked out from what it found (docs/task-workflow.md §1-2). Pure, so the
// stop cases are tested without git or GitHub.
import { isTaskBranch } from "./branch-name.mjs";

/**
 * facts: { ref, followUp, branch (from --title, or null), conflictOk, worktreeExists,
 *          local: [branch], remote: [branch] (both only `<REF>-*` branches),
 *          prs: { [branch]: [{ number, state, url, mergeable, isCrossRepository }] }
 *          (by head branch, including PRs found by title whose branch is gone or not `<REF>-*`),
 *          ahead: { [branch]: commits the local branch has that origin's doesn't } }
 * Returns { stop: reason }, { usage: reason } or a plan:
 *   { mode: "first", branch } | { mode: "follow-up", branch, pr, local: "create" | "reset" }.
 */
export function planStart(f) {
  if (f.worktreeExists) return { stop: `.worktrees/${f.ref} already exists: an earlier run didn't clean up; finish or remove it first` };
  const branches = [...new Set([...f.local, ...f.remote])].sort();
  // prs may also hold PRs found by title whose branch is gone (deleted after a merge) or isn't <REF>-*.
  const prs = Object.entries(f.prs).flatMap(([b, list]) => list.map((pr) => ({ ...pr, branch: b })));
  const open = prs.filter((pr) => pr.state === "OPEN");
  const finished = prs.find((pr) => pr.state !== "OPEN");
  // Only a <REF>-... branch of this repo is built, the same branches ship hands over.
  const foreign = (pr) =>
    (!isTaskBranch(f.ref, pr.branch) || pr.isCrossRepository) && {
      stop: `PR #${pr.number} for ${f.ref} is on ${pr.isCrossRepository ? "a fork's branch " : ""}${pr.branch}, not a ${f.ref}-... branch of this repo: the task scripts build and ship only those; build it by hand or give the task a ${f.ref}-... branch`,
    };
  const finishedStop = finished && { stop: `PR #${finished.number} (${finished.branch}) is ${finished.state.toLowerCase()}: a finished branch doesn't get another build` };

  if (!f.followUp) {
    if (open.length) return foreign(open[0]) || { stop: `PR #${open[0].number} is open for ${open[0].branch}: this is a follow-up build, rerun with --follow-up` };
    if (finishedStop) return finishedStop;
    if (branches.length) return { stop: `branch ${branches[0]} already exists with no PR: an earlier run stopped part-way` };
    if (!f.branch) return { usage: `a first build needs --title "<task title>" to name the branch` };
    return { mode: "first", branch: f.branch };
  }

  if (open.length === 0) return finishedStop ?? { stop: `no open PR for ${f.ref}: run a first build, without --follow-up` };
  if (open.length > 1) return { stop: `several open PRs for ${f.ref} (${open.map((pr) => `#${pr.number}`).join(", ")}): close the extra ones first` };
  const pr = open[0];
  if (foreign(pr)) return foreign(pr);
  if (pr.mergeable === "CONFLICTING" && !f.conflictOk)
    return { stop: `PR #${pr.number} conflicts with main: merge origin/main into ${pr.branch} (rerun with --conflict-ok to set up the worktree for that)` };
  if (!f.remote.includes(pr.branch)) return { stop: `PR #${pr.number}'s branch ${pr.branch} isn't on origin` };
  if (!f.local.includes(pr.branch)) return { mode: "follow-up", branch: pr.branch, pr, local: "create" };
  if (f.ahead[pr.branch] > 0)
    return { stop: `local branch ${pr.branch} has ${f.ahead[pr.branch]} commit(s) origin doesn't: push or drop them first (never discard them by hand without checking)` };
  return { mode: "follow-up", branch: pr.branch, pr, local: "reset" };
}
