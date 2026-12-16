// What the task scripts ask git and gh about the repository. Every function takes the main
// checkout's root, which mainRoot finds from the current directory (the main checkout or a task's
// worktree).
import { existsSync } from "node:fs";
import path, { dirname, join } from "node:path";
import { exec, firstLine } from "./exec.mjs";
import { isTaskBranch } from "./branch-name.mjs";
import { fail, usage } from "./report.mjs";

/** Runs git and returns its trimmed stdout, or throws a failure with git's own message. */
export function git(cwd, args, what) {
  const r = exec("git", args, { cwd });
  if (!r.ok) throw fail(`${what ?? `git ${args[0]}`} failed: ${firstLine(r.stderr || r.stdout)}`, r.out);
  return r.stdout.trim();
}

/** The main checkout (the parent of the shared .git), from wherever the script runs. */
export function mainRoot(cwd = process.cwd()) {
  const r = exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd });
  if (!r.ok) throw usage("not inside a git checkout: run it from the repository or a task's worktree");
  return dirname(r.stdout.trim());
}

export const worktreeDir = (root, ref) => join(root, ".worktrees", ref);
export const worktreeExists = (root, ref) => existsSync(worktreeDir(root, ref));

/** Whether `cwd` is `dir` or inside it (`p` is node:path's posix or win32 flavour, for tests). */
export function isInside(dir, cwd, p = path) {
  const rel = p.relative(dir, cwd);
  return rel === "" || (!rel.startsWith("..") && !p.isAbsolute(rel));
}

/** Branch names (without `origin/`) matching the task's `<REF>-*`, locally and on origin. */
export function taskBranches(root, ref) {
  const list = (prefix) =>
    git(root, ["for-each-ref", "--format=%(refname)", `${prefix}${ref}-*`])
      .split("\n")
      .filter(Boolean)
      .map((r) => r.slice(prefix.length));
  return { local: list("refs/heads/"), remote: list("refs/remotes/origin/") };
}

/** How many commits `a` has that `b` doesn't. */
export const commitsAhead = (root, a, b) => Number(git(root, ["rev-list", "--count", `${b}..${a}`]));

/**
 * Every PR (any state) whose head is a branch of this name: [{ number, state, url, mergeable,
 * headRefName, isCrossRepository }] (a fork's branch may share the name).
 */
export function pullRequests(root, branch) {
  const r = exec("gh", ["pr", "list", "--head", branch, "--state", "all", "--json", "number,state,url,mergeable,headRefName,isCrossRepository"], { cwd: root });
  if (!r.ok) throw fail(`gh pr list failed: ${firstLine(r.stderr || r.stdout)}`, r.out);
  return JSON.parse(r.stdout || "[]");
}

/**
 * The task's PRs found by title (`<REF>: ...`) or head (`<REF>-...`), so a PR whose branch was
 * deleted after the merge still counts. Same shape as pullRequests.
 */
export function taskPullRequests(root, ref) {
  const r = exec("gh", ["pr", "list", "--state", "all", "--search", `"${ref}" in:title`, "--limit", "500", "--json", "number,state,url,mergeable,headRefName,isCrossRepository,title"], { cwd: root });
  if (!r.ok) throw fail(`gh pr list failed: ${firstLine(r.stderr || r.stdout)}`, r.out);
  return JSON.parse(r.stdout || "[]").filter((pr) => pr.title.startsWith(`${ref}:`) || isTaskBranch(ref, pr.headRefName));
}
