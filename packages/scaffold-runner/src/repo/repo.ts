/** A task script's outcome: exit code (scripts/task/lib/report.mjs: 0 ok, 1 failed, 2 usage, 3 stopped) and output. */
export interface ScriptResult {
  code: number | null;
  output: string;
}

/** How merging `origin/main` into a task's branch went. */
export type MainMerge = "up-to-date" | "merged" | "conflict";

/**
 * The repository side of a run: the main checkout and the task's worktree, through git and the
 * task scripts (RUN-2). Task scripts run from the main checkout; they change only the task's
 * worktree and branch.
 */
export interface Repo {
  /** The main checkout's path; the agents' working directory. */
  readonly root: string;
  /** `.worktrees/<REF>` under the main checkout. */
  worktree(ref: string): string;
  worktreeExists(ref: string): Promise<boolean>;
  /** Fetches and fast-forwards the main checkout to `origin/main`, before every task and agent. */
  pullMain(): Promise<void>;
  start(ref: string, mode: { title: string } | { followUp: true; conflictOk?: boolean }): Promise<ScriptResult>;
  check(ref: string): Promise<ScriptResult>;
  /** Pushes (and on a first build opens the PR, with the body from `bodyFile`), keeping the worktree. */
  ship(ref: string, bodyFile: string | null): Promise<ScriptResult & { prUrl: string | null }>;
  /** `git worktree remove` without force; false (and the worktree left) when git refuses. */
  removeWorktree(ref: string): Promise<boolean>;
  /** The worktree's branch and HEAD. */
  branch(ref: string): Promise<string>;
  head(ref: string): Promise<string>;
  /** Files the branch changes against `origin/main`. */
  changedPaths(ref: string): Promise<string[]>;
  /** Whether `origin/<branch>` lacks commits of `origin/main` (after a fetch). */
  isBehindMain(branch: string): Promise<boolean>;
  /** Merges `origin/main` into the worktree's branch; a conflict is left in place for the agent. */
  mergeMain(ref: string): Promise<{ result: MainMerge; conflicted: string[] }>;
  /** Commits since `since` that aren't merges (what a re-review needs to see). */
  ownCommitsSince(ref: string, since: string): Promise<number>;
  /** Deletes a merged task branch locally and on origin; best effort. */
  deleteBranch(branch: string): Promise<void>;
}
