#!/usr/bin/env node
// scripts/task/start.mjs <REF> (--title "<task title>" | --follow-up [--conflict-ok]) [--no-build]
//
// Sets up a task's worktree as docs/task-workflow.md §1-2 says: fetches origin, works out whether
// this is a first build (no branch or PR yet) or a follow-up build (an open PR), stops on the cases
// that need a person, creates .worktrees/<REF> on the right branch, then `npm ci --ignore-scripts`
// and `npm run build` in it. Prints one line per step; on failure, the error and a one-line reason.
// The title names the branch (`<REF>-<slug>`) and is kept as the branch's description, where
// `ship` reads it for the PR title. Claiming the task and other tracker updates stay with the
// agent or runner. Exit codes: see lib/report.mjs (3 = stopped, the task needs something else).
import { parseArgs } from "node:util";
import { errorLine, exec } from "./lib/exec.mjs";
import { branchName, isRef } from "./lib/branch-name.mjs";
import { commitsAhead, git, mainRoot, pullRequests, taskBranches, taskPullRequests, worktreeDir, worktreeExists } from "./lib/repo.mjs";
import { fail, main, ok, failed, seconds, stop, tail, usage } from "./lib/report.mjs";
import { planStart } from "./lib/start-plan.mjs";

await main("start", async () => {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        title: { type: "string" },
        "follow-up": { type: "boolean", default: false },
        "conflict-ok": { type: "boolean", default: false },
        "no-build": { type: "boolean", default: false },
      },
    });
  } catch (e) {
    throw usage(e.message);
  }
  const [ref, ...extra] = args.positionals;
  if (!ref || extra.length || !isRef(ref)) throw usage(`usage: start <REF> (--title "<task title>" | --follow-up [--conflict-ok]) [--no-build]`);
  const { title, "follow-up": followUp, "conflict-ok": conflictOk, "no-build": noBuild } = args.values;
  if (followUp && title !== undefined) throw usage("--title is for a first build; a follow-up build takes the branch of the open PR");
  if (!followUp && title === undefined) throw usage(`a first build needs --title "<task title>" to name the branch; a follow-up build takes --follow-up`);
  if (conflictOk && !followUp) throw usage("--conflict-ok is for a follow-up build (--follow-up)");
  const branch = title ? branchName(ref, title) : null;
  if (title !== undefined && !branch) throw usage(`--title "${title}" has no letters or digits to name a branch with`);

  const root = mainRoot();
  let t = Date.now();
  git(root, ["fetch", "--prune", "--quiet", "origin"], "git fetch origin");
  ok("fetch origin", seconds(t));

  const { local, remote } = taskBranches(root, ref);
  const prs = {};
  const ahead = {};
  for (const b of new Set([...local, ...remote])) {
    prs[b] = pullRequests(root, b);
    if (local.includes(b) && remote.includes(b)) ahead[b] = commitsAhead(root, b, `origin/${b}`);
  }
  // PRs found by title count for the stop cases (a merged PR whose branch was deleted); planStart
  // builds only a <REF>-... branch of this repo, the branches ship accepts, so a PR on another
  // branch (or a fork's) is never checked out or moved here.
  for (const pr of taskPullRequests(root, ref)) {
    const known = (prs[pr.headRefName] ??= []);
    if (!known.some((p) => p.number === pr.number)) known.push(pr);
  }
  const plan = planStart({ ref, followUp, branch, conflictOk, worktreeExists: worktreeExists(root, ref), local, remote, prs, ahead });
  if (plan.usage) throw usage(plan.usage);
  if (plan.stop) throw stop(plan.stop);

  const wt = worktreeDir(root, ref);
  const rel = `.worktrees/${ref}`;
  if (plan.mode === "first") {
    git(root, ["worktree", "add", "--quiet", "-b", plan.branch, rel, "origin/main"], "git worktree add");
    git(root, ["config", `branch.${plan.branch}.description`, title]);
    ok(`worktree ${rel}`, `first build, new branch ${plan.branch} from origin/main`);
  } else {
    if (plan.local === "create") git(root, ["worktree", "add", "--quiet", "-b", plan.branch, rel, `origin/${plan.branch}`], "git worktree add");
    else {
      git(root, ["branch", "-f", plan.branch, `origin/${plan.branch}`], "git branch -f");
      git(root, ["worktree", "add", "--quiet", rel, plan.branch], "git worktree add");
    }
    ok(`worktree ${rel}`, `follow-up build of PR #${plan.pr.number}, branch ${plan.branch} as on origin`);
  }

  if (!noBuild) {
    for (const [label, cmd] of [
      ["npm ci", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"]],
      ["build", ["run", "build"]],
    ]) {
      t = Date.now();
      const r = exec("npm", cmd, { cwd: wt });
      if (!r.ok) {
        failed(label, seconds(t));
        const over =
          plan.mode === "first"
            ? `or remove both it and the branch to start over (git worktree remove ${rel}; git branch -D ${plan.branch}): a branch left with no PR stops the next start`
            : `or remove it to start over (git worktree remove ${rel}; the branch stays, as on origin)`;
        throw fail(`${label} failed in ${rel}: ${errorLine(r.out) ?? "see the output above"} (fix it there and carry on, ${over})`, tail(r.out));
      }
      ok(label, seconds(t));
    }
  }
  ok(`ready ${ref}`, `${plan.mode} build; branch ${plan.branch}; worktree ${wt}`);
});
