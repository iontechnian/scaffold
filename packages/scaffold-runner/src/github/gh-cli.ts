import { exec, lastLines } from "../exec.js";
import { silentLog, type Log } from "../log.js";
import type { ChecksResult, GitHub, PrStatus } from "./github.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Failed polls in a row (gh or GitHub erroring) before a CI wait gives up; fewer are logged and retried. */
export const MAX_FAILED_CHECK_POLLS = 5;

/** A check run as GitHub's API lists it for a commit. */
export interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
}

const PASSING = ["success", "neutral", "skipped"];

/** Turns a commit's check runs into a result, or null while one hasn't completed. */
export function checksOutcome(runs: CheckRun[]): ChecksResult | null {
  if (runs.some((r) => r.status !== "completed")) return null;
  const failing = runs.filter((r) => !PASSING.includes(r.conclusion ?? "")).map((r) => r.name);
  const passed = runs.filter((r) => r.conclusion === "success").length;
  return { green: failing.length === 0, failing, summary: failing.length ? `CI red: ${failing.join(", ")}` : `CI green: ${passed} check${passed === 1 ? "" : "s"} passed` };
}

/** `GitHub` through the `gh` CLI, run in the main checkout so it knows the repo. */
export class GhCli implements GitHub {
  constructor(
    private readonly repoDir: string,
    private readonly pollMs = 30_000,
    /** How long a commit may have no check runs at all before the wait gives up (not green: a repo without CI parks). */
    private readonly noChecksMs = 15 * 60_000,
    private readonly log: Log = silentLog,
  ) {}

  protected async gh(args: string[], input?: string): Promise<string> {
    const r = await exec("gh", args, { cwd: this.repoDir, input, timeoutMs: 5 * 60_000 });
    if (r.code !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${lastLines(r.output, 10)}`);
    return r.stdout;
  }

  async findPr(branch: string) {
    const list = JSON.parse(await this.gh(["pr", "list", "--head", branch, "--state", "open", "--json", "number,url"])) as { number: number; url: string }[];
    return list[0] ?? null;
  }

  async prStatus(pr: string): Promise<PrStatus> {
    return JSON.parse(await this.gh(["pr", "view", pr, "--json", "state,mergeable,headRefName"])) as PrStatus;
  }

  async waitForChecks(sha: string, timeoutMs: number): Promise<ChecksResult> {
    // The pushed commit's own check runs, so checks of the head before the push are never read.
    // A failed poll (gh or GitHub erroring for a moment) is retried; only MAX_FAILED_CHECK_POLLS in a row give up.
    const start = Date.now();
    let failures = 0;
    let runs: CheckRun[] = [];
    for (;;) {
      try {
        const out = await this.gh(["api", `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`, "--jq", "[.check_runs[] | {name, status, conclusion}]"]);
        runs = JSON.parse(out || "[]") as CheckRun[];
        failures = 0;
        const outcome = runs.length ? checksOutcome(runs) : null;
        if (outcome) return outcome;
      } catch (e) {
        failures++;
        if (failures >= MAX_FAILED_CHECK_POLLS) throw new Error(`CI couldn't be read ${failures} times in a row: ${(e as Error).message}`);
        this.log.error(`CI poll for ${sha.slice(0, 12)} failed (${failures} of ${MAX_FAILED_CHECK_POLLS}): ${(e as Error).message}`);
      }
      const waited = Date.now() - start;
      if (!runs.length && waited > this.noChecksMs) return { green: false, failing: [], summary: `no CI checks reported in ${Math.round(this.noChecksMs / 60_000)} minutes` };
      if (waited > timeoutMs) return { green: false, failing: [], summary: `CI still pending after ${Math.round(timeoutMs / 60_000)} minutes` };
      await sleep(this.pollMs);
    }
  }

  async merge(pr: string) {
    await this.gh(["pr", "merge", pr, "--merge"]);
  }

  async comment(pr: string, body: string) {
    await this.gh(["pr", "comment", pr, "--body-file", "-"], body);
  }
}
