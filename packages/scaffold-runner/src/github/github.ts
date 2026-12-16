/** A pull request's state as the runner needs it (`gh pr view --json`). */
export interface PrStatus {
  state: "OPEN" | "MERGED" | "CLOSED";
  /** MERGEABLE, CONFLICTING or UNKNOWN (GitHub hasn't worked it out yet). */
  mergeable: string;
  headRefName: string;
}

/** How CI ended on a PR: green, or red with the failing checks' names. */
export interface ChecksResult {
  green: boolean;
  failing: string[];
  /** e.g. "3 checks passed" or "no checks reported in 10 minutes". */
  summary: string;
}

/** What the runner does on GitHub, through `gh` (the sandbox's scoped token). PRs are named by URL. */
export interface GitHub {
  /** The open PR on a branch, if there is one. */
  findPr(branch: string): Promise<{ number: number; url: string } | null>;
  prStatus(pr: string): Promise<PrStatus>;
  /** Waits until no check is pending, or the timeout. */
  waitForChecks(pr: string, timeoutMs: number): Promise<ChecksResult>;
  /** `gh pr merge --merge` (never `--admin`); throws with gh's message when GitHub refuses. */
  merge(pr: string): Promise<void>;
  comment(pr: string, body: string): Promise<void>;
}
