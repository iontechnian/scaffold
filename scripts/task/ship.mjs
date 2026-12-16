#!/usr/bin/env node
// scripts/task/ship.mjs <REF> [--body-file <file>] [--title "<task title>"] [--keep-worktree]
//
// Hands a task's committed work over (docs/task-workflow.md §4): checks .worktrees/<REF> has no
// uncommitted changes, pushes its branch (never forced), opens the PR on a first build
// (`<REF>: <title>`, the title kept by `start` unless --title is given; the body from --body-file,
// with a `Task: <REF>` line added if it has none) or leaves the open PR as it is on a follow-up,
// then removes the worktree (the branch stays). The last line printed is the PR URL. Moving the
// task to review, the result comment and linking the PR stay with the agent or runner. Exit codes:
// see lib/report.mjs.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { exec, firstLine } from "./lib/exec.mjs";
import { isRef, isTaskBranch } from "./lib/branch-name.mjs";
import { withTaskLine } from "./lib/pr-body.mjs";
import { git, mainRoot, pullRequests, worktreeDir } from "./lib/repo.mjs";
import { fail, main, ok, out, seconds, stop, usage } from "./lib/report.mjs";

const USAGE = `usage: ship <REF> [--body-file <file>] [--title "<task title>"] [--keep-worktree]`;

await main("ship", async () => {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: { "body-file": { type: "string" }, title: { type: "string" }, "keep-worktree": { type: "boolean", default: false } },
    });
  } catch (e) {
    throw usage(`${e.message}; ${USAGE}`);
  }
  const [ref, ...extra] = args.positionals;
  if (!ref || extra.length || !isRef(ref)) throw usage(USAGE);
  const { "body-file": bodyFile, "keep-worktree": keep } = args.values;

  const root = mainRoot();
  const wt = worktreeDir(root, ref);
  const rel = `.worktrees/${ref}`;
  const inside = relative(wt, process.cwd());
  if (!keep && (inside === "" || (!inside.startsWith("..") && !isAbsolute(inside))))
    throw usage(`run ship from the main checkout (${root}), not from inside ${rel}, which it removes`);
  if (!existsSync(wt)) throw stop(`${rel} doesn't exist: nothing to ship (start the task first)`);
  const branch = git(wt, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (!isTaskBranch(ref, branch)) throw stop(`${rel} is on ${branch}, not a ${ref}-... branch`);
  const dirty = git(wt, ["status", "--porcelain"]);
  if (dirty) throw stop(`${rel} has uncommitted changes (${dirty.split("\n").length} file(s)): commit or remove them first`);
  if (Number(git(wt, ["rev-list", "--count", "origin/main..HEAD"])) === 0) throw stop(`${branch} has no commits beyond origin/main: nothing to ship`);

  const prs = pullRequests(root, branch);
  const open = prs.find((pr) => pr.state === "OPEN");
  const finished = prs.find((pr) => pr.state !== "OPEN");
  if (!open && finished) throw stop(`PR #${finished.number} for ${branch} is ${finished.state.toLowerCase()}: a finished branch doesn't get another push`);

  let title = null;
  let body = null;
  if (!open) {
    title = args.values.title ?? exec("git", ["config", `branch.${branch}.description`], { cwd: root }).stdout.trim();
    if (!title) throw usage(`a first build's PR needs a title: pass --title "<task title>" (start keeps it when given --title)`);
    if (!bodyFile) throw usage(`a first build's PR needs --body-file <file> (summary, how it was checked, review before PR)`);
    if (!existsSync(bodyFile)) throw usage(`--body-file ${bodyFile} doesn't exist`);
    body = withTaskLine(readFileSync(bodyFile, "utf8"), ref);
  }

  let t = Date.now();
  const push = exec("git", ["push", "--quiet", "-u", "origin", branch], { cwd: wt });
  if (!push.ok) throw fail(`git push failed: ${firstLine(push.stderr)} (never force-push; merge origin/${branch} in if it moved)`, push.out);
  ok(`push ${branch}`, seconds(t));

  let url;
  if (open) {
    url = open.url;
    if (args.values.title !== undefined || bodyFile) out(`warn  --title and --body-file apply only when ship opens the PR; PR #${open.number} keeps its own (edit it with gh pr edit)`);
    ok(`PR #${open.number} updated`, "follow-up build");
  } else {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-ship-"));
    try {
      const file = join(dir, "body.md");
      writeFileSync(file, `${body}\n`);
      t = Date.now();
      const pr = exec("gh", ["pr", "create", "--base", "main", "--head", branch, "--title", `${ref}: ${title}`, "--body-file", file], { cwd: root });
      if (!pr.ok) throw fail(`gh pr create failed: ${firstLine(pr.stderr || pr.stdout)} (the branch is pushed; rerun ship to try again)`, pr.out);
      url = pr.stdout.trim().split(/\r?\n/).pop();
      ok("PR opened", seconds(t));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  if (keep) out(`skip  remove ${rel} (--keep-worktree)`);
  else {
    const rm = exec("git", ["worktree", "remove", rel], { cwd: root });
    if (rm.ok) ok(`removed ${rel}`, `branch ${branch} stays`);
    else out(`warn  ${rel} not removed: ${firstLine(rm.stderr)} (left for a person; never force it)`);
  }
  out(url);
});
