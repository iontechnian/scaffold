/** A task script's outcome: exit code (scripts/task/lib/report.mjs: 0 ok, 1 failed, 2 usage, 3 stopped) and output. */
export interface ScriptResult {
  code: number | null;
  output: string;
}

/** How merging `origin/main` into a task's branch went. */
export type MainMerge = "up-to-date" | "merged" | "conflict";

/** A merge in the worktree: whether one is in progress, the files still unmerged, whether HEAD contains `origin/main`. */
export interface MergeState {
  inProgress: boolean;
  unmerged: string[];
  containsMain: boolean;
}

/**
 * `git fetch` failed while merging main in: usually GitHub briefly unreachable, so the caller retries
 * rather than parking (RUN-27).
 */
export class FetchError extends Error {
  override name = "FetchError";
}

/** What a merge-conflict decision agent gets (runner.md §6: both diffs and the conflict), each clipped. */
export interface ConflictCase {
  /** The branch's own changes since it and main parted (`merge-base..HEAD`), to the conflicted files. */
  ours: string;
  /** Main's changes since then (`merge-base..MERGE_HEAD`), to the conflicted files. */
  theirs: string;
  /** `git diff` of the conflicted files as they are now, conflict markers included. */
  conflict: string;
}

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
  /** `scripts/task/start`; with `build: false` (`--no-build`) it only sets up the branch and worktree, and `install` does the rest. */
  start(ref: string, mode: { title: string } | { followUp: true; conflictOk?: boolean }, opts?: { build?: boolean }): Promise<ScriptResult>;
  /** `npm ci --ignore-scripts` and `npm run build` in the worktree: the part of `start` that touches only the worktree. */
  install(ref: string): Promise<ScriptResult>;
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
  /** The worktree's uncommitted changes, untracked files included (`git status --porcelain`, as `ship` checks). */
  uncommitted(ref: string): Promise<string[]>;
  /** Merges `origin/main` into the worktree's branch; a conflict is left in place for the agent. A failed fetch throws `FetchError`. */
  mergeMain(ref: string): Promise<{ result: MainMerge; conflicted: string[] }>;
  /**
   * How many commits `origin/<branch>` has that the worktree's HEAD lacks (after `mergeMain`'s fetch):
   * more than 0 means the branch was rewritten (rebased, reset, amended) or someone else pushed, and
   * `ship`, which never forces, can't push it (RUN-28). 0 when the branch isn't on origin yet.
   */
  divergedFromOrigin(ref: string): Promise<number>;
  /** The merge state of the worktree (after a decision agent said it resolved a conflict). */
  mergeState(ref: string): Promise<MergeState>;
  /** `git merge --abort` when a merge is in progress (a parked conflict leaves the worktree clean). */
  abortMerge(ref: string): Promise<void>;
  /** The case a merge-conflict decision agent gets, while the merge is in progress. */
  conflictCase(ref: string, files: string[]): Promise<ConflictCase>;
  /** The branch's diff against `origin/main` (a review-finding decision's case). */
  diff(ref: string): Promise<string>;
  /** Commits since `since` that aren't merges (what a re-review needs to see). */
  ownCommitsSince(ref: string, since: string): Promise<number>;
  /** Deletes a merged task branch locally and on origin; best effort. */
  deleteBranch(branch: string): Promise<void>;
}
