import type { ConflictCase, MainMerge, MergeState, Repo, ScriptResult } from "./repo.js";

/**
 * A `Repo` whose commands on the main checkout and the repository's shared refs run one at a time
 * (RUN-19). With several runs at once, two pipelines could otherwise pull main, fetch, add or remove
 * worktrees or push together, and git refuses a second writer of the same lock (`index.lock`,
 * `FETCH_HEAD`, a ref's lock). Commands that only touch one task's worktree (the checks, reading its
 * branch, its diff, and `start`'s install and build, run apart from its git part) run as they come.
 */
export class SerialRepo implements Repo {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly inner: Repo) {}

  /** Runs `fn` once every command queued before it has ended, whether it succeeded or not. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => {});
    return next;
  }

  get root() {
    return this.inner.root;
  }
  worktree(ref: string) {
    return this.inner.worktree(ref);
  }
  worktreeExists(ref: string) {
    return this.inner.worktreeExists(ref);
  }
  pullMain() {
    return this.serial(() => this.inner.pullMain());
  }
  /** Sets up the branch and worktree one at a time (`--no-build`), then installs and builds in the worktree beside the others. */
  async start(ref: string, mode: { title: string } | { followUp: true; conflictOk?: boolean }, opts: { build?: boolean } = {}): Promise<ScriptResult> {
    const setUp = await this.serial(() => this.inner.start(ref, mode, { build: false }));
    if (setUp.code !== 0 || opts.build === false) return setUp;
    const built = await this.inner.install(ref);
    return { code: built.code, output: `${setUp.output.trimEnd()}\n${built.output}` };
  }
  install(ref: string) {
    return this.inner.install(ref);
  }
  check(ref: string) {
    return this.inner.check(ref);
  }
  ship(ref: string, bodyFile: string | null) {
    return this.serial(() => this.inner.ship(ref, bodyFile));
  }
  removeWorktree(ref: string) {
    return this.serial(() => this.inner.removeWorktree(ref));
  }
  branch(ref: string) {
    return this.inner.branch(ref);
  }
  head(ref: string) {
    return this.inner.head(ref);
  }
  changedPaths(ref: string) {
    return this.inner.changedPaths(ref);
  }
  isBehindMain(branch: string) {
    return this.serial(() => this.inner.isBehindMain(branch));
  }
  mergeMain(ref: string): Promise<{ result: MainMerge; conflicted: string[] }> {
    // It fetches first, which writes the shared refs.
    return this.serial(() => this.inner.mergeMain(ref));
  }
  mergeState(ref: string): Promise<MergeState> {
    return this.inner.mergeState(ref);
  }
  abortMerge(ref: string) {
    return this.inner.abortMerge(ref);
  }
  conflictCase(ref: string, files: string[]): Promise<ConflictCase> {
    return this.inner.conflictCase(ref, files);
  }
  diff(ref: string) {
    return this.inner.diff(ref);
  }
  ownCommitsSince(ref: string, since: string) {
    return this.inner.ownCommitsSince(ref, since);
  }
  deleteBranch(branch: string) {
    return this.serial(() => this.inner.deleteBranch(branch));
  }
}
