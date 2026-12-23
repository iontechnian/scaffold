import { existsSync } from "node:fs";
import { join } from "node:path";
import { exec, lastLines } from "../exec.js";
import { FetchError, type ConflictCase, type MainMerge, type MergeState, type Repo, type ScriptResult } from "./repo.js";

const MIN = 60_000;
/** How long each command may run before it is stopped, so a hung build or test can't stall the runner. */
export const TIMEOUTS = { git: 10 * MIN, start: 30 * MIN, check: 60 * MIN, ship: 15 * MIN } as const;

/** `Repo` through git and `scripts/task/{start,check,ship}.mjs` in the main checkout. */
export class ScriptsRepo implements Repo {
  constructor(readonly root: string) {}

  worktree(ref: string) {
    return join(this.root, ".worktrees", ref);
  }

  async worktreeExists(ref: string) {
    return existsSync(this.worktree(ref));
  }

  private async git(cwd: string, args: string[]): Promise<string> {
    const r = await exec("git", args, { cwd, timeoutMs: TIMEOUTS.git });
    if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${lastLines(r.output, 10)}`);
    return r.stdout.trim();
  }

  private script(name: "start" | "check" | "ship", args: string[], cwd = this.root): Promise<ScriptResult> {
    return exec(process.execPath, [join(this.root, "scripts", "task", `${name}.mjs`), ...args], { cwd, timeoutMs: TIMEOUTS[name] });
  }

  async pullMain() {
    const branch = await this.git(this.root, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (branch !== "main") throw new Error(`The main checkout ${this.root} is on ${branch}, not main; the runner pulls main there before every task.`);
    await this.git(this.root, ["pull", "--ff-only", "--quiet", "origin", "main"]);
  }

  start(ref: string, mode: { title: string } | { followUp: true; conflictOk?: boolean }, opts: { build?: boolean } = {}) {
    const args = "title" in mode ? ["--title", mode.title] : ["--follow-up", ...(mode.conflictOk ? ["--conflict-ok"] : [])];
    return this.script("start", [ref, ...args, ...(opts.build === false ? ["--no-build"] : [])]);
  }

  async install(ref: string): Promise<ScriptResult> {
    const lines: string[] = [];
    for (const [label, args] of [
      ["npm ci", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"]],
      ["build", ["run", "build"]],
    ] as const) {
      const r = await exec("npm", [...args], { cwd: this.worktree(ref), timeoutMs: TIMEOUTS.start });
      if (r.code !== 0) return { code: r.code ?? 1, output: [...lines, lastLines(r.output, 30), `failed ${label} in ${this.worktree(ref)}`].join("\n") };
      lines.push(`ok    ${label}`);
    }
    return { code: 0, output: lines.join("\n") };
  }

  check(ref: string) {
    return this.script("check", [], this.worktree(ref));
  }

  async ship(ref: string, bodyFile: string | null) {
    const r = await this.script("ship", [ref, "--keep-worktree", ...(bodyFile ? ["--body-file", bodyFile] : [])]);
    const last = r.output.trimEnd().split(/\r?\n/).at(-1) ?? "";
    return { ...r, prUrl: r.code === 0 && /^https?:\/\//.test(last) ? last.trim() : null };
  }

  async removeWorktree(ref: string) {
    if (!existsSync(this.worktree(ref))) return true;
    const r = await exec("git", ["worktree", "remove", this.worktree(ref)], { cwd: this.root, timeoutMs: TIMEOUTS.git });
    return r.code === 0;
  }

  branch(ref: string) {
    return this.git(this.worktree(ref), ["rev-parse", "--abbrev-ref", "HEAD"]);
  }

  head(ref: string) {
    return this.git(this.worktree(ref), ["rev-parse", "HEAD"]);
  }

  async changedPaths(ref: string) {
    const out = await this.git(this.worktree(ref), ["diff", "--name-only", "origin/main...HEAD"]);
    return out ? out.split("\n") : [];
  }

  async isBehindMain(branch: string) {
    await this.git(this.root, ["fetch", "--quiet", "origin"]);
    const r = await exec("git", ["merge-base", "--is-ancestor", "origin/main", `origin/${branch}`], { cwd: this.root, timeoutMs: TIMEOUTS.git });
    if (r.code !== 0 && r.code !== 1) throw new Error(`git merge-base failed: ${lastLines(r.output, 10)}`);
    return r.code === 1;
  }

  async uncommitted(ref: string) {
    const out = await this.git(this.worktree(ref), ["status", "--porcelain"]);
    return out ? out.split("\n") : [];
  }

  async mergeMain(ref: string): Promise<{ result: MainMerge; conflicted: string[] }> {
    const wt = this.worktree(ref);
    await this.git(wt, ["fetch", "--quiet", "origin"]).catch((e: Error) => {
      throw new FetchError(e.message);
    });
    const behind = await exec("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"], { cwd: wt, timeoutMs: TIMEOUTS.git });
    if (behind.code === 0) return { result: "up-to-date", conflicted: [] };
    const r = await exec("git", ["merge", "--no-edit", "origin/main"], { cwd: wt, timeoutMs: TIMEOUTS.git });
    if (r.code === 0) return { result: "merged", conflicted: [] };
    const files = await this.git(wt, ["diff", "--name-only", "--diff-filter=U"]);
    if (!files) throw new Error(`git merge origin/main failed: ${lastLines(r.output, 10)}`);
    return { result: "conflict", conflicted: files.split("\n") };
  }

  async divergedFromOrigin(ref: string) {
    const wt = this.worktree(ref);
    const remote = `refs/remotes/origin/${await this.branch(ref)}`;
    const has = await exec("git", ["rev-parse", "-q", "--verify", remote], { cwd: wt, timeoutMs: TIMEOUTS.git });
    if (has.code !== 0) return 0;
    return Number(await this.git(wt, ["rev-list", "--count", `HEAD..${remote}`])) || 0;
  }

  async mergeState(ref: string): Promise<MergeState> {
    const wt = this.worktree(ref);
    const head = await exec("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: wt, timeoutMs: TIMEOUTS.git });
    const unmerged = await this.git(wt, ["diff", "--name-only", "--diff-filter=U"]);
    const contains = await exec("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"], { cwd: wt, timeoutMs: TIMEOUTS.git });
    if (contains.code !== 0 && contains.code !== 1) throw new Error(`git merge-base failed: ${lastLines(contains.output, 10)}`);
    return { inProgress: head.code === 0, unmerged: unmerged ? unmerged.split("\n") : [], containsMain: contains.code === 0 };
  }

  async abortMerge(ref: string) {
    const wt = this.worktree(ref);
    const head = await exec("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: wt, timeoutMs: TIMEOUTS.git });
    if (head.code === 0) await this.git(wt, ["merge", "--abort"]);
  }

  async conflictCase(ref: string, files: string[]): Promise<ConflictCase> {
    const wt = this.worktree(ref);
    const base = await this.git(wt, ["merge-base", "HEAD", "MERGE_HEAD"]);
    return {
      ours: await this.git(wt, ["diff", `${base}..HEAD`, "--", ...files]),
      theirs: await this.git(wt, ["diff", `${base}..MERGE_HEAD`, "--", ...files]),
      conflict: await this.git(wt, ["diff", "--", ...files]),
    };
  }

  diff(ref: string) {
    return this.git(this.worktree(ref), ["diff", "origin/main...HEAD"]);
  }

  async ownCommitsSince(ref: string, since: string) {
    const out = await this.git(this.worktree(ref), ["rev-list", "--count", "--no-merges", `${since}..HEAD`]);
    return Number(out) || 0;
  }

  async deleteBranch(branch: string) {
    await exec("git", ["push", "--quiet", "origin", "--delete", branch], { cwd: this.root, timeoutMs: TIMEOUTS.git });
    await exec("git", ["branch", "-d", branch], { cwd: this.root, timeoutMs: TIMEOUTS.git });
  }
}
