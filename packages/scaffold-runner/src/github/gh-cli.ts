import { exec, lastLines } from "../exec.js";
import type { ChecksResult, GitHub, PrStatus } from "./github.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Turns `gh pr checks --json name,bucket` into a result, or null while a check is pending. */
export function checksOutcome(checks: { name: string; bucket: string }[]): ChecksResult | null {
  if (checks.some((c) => c.bucket === "pending")) return null;
  const failing = checks.filter((c) => c.bucket === "fail" || c.bucket === "cancel").map((c) => c.name);
  const passed = checks.filter((c) => c.bucket === "pass").length;
  return { green: failing.length === 0, failing, summary: failing.length ? `CI red: ${failing.join(", ")}` : `CI green: ${passed} check${passed === 1 ? "" : "s"} passed` };
}

/** `GitHub` through the `gh` CLI, run in the main checkout so it knows the repo. */
export class GhCli implements GitHub {
  constructor(
    private readonly repoDir: string,
    private readonly pollMs = 30_000,
    /** How long a PR may have no checks at all before CI counts as green (a repo without CI). */
    private readonly noChecksMs = 10 * 60_000,
  ) {}

  private async gh(args: string[], input?: string): Promise<string> {
    const r = await exec("gh", args, { cwd: this.repoDir, input });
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

  async waitForChecks(pr: string, timeoutMs: number): Promise<ChecksResult> {
    const start = Date.now();
    for (;;) {
      // gh exits 8 while checks are pending and 1 when one failed, printing the JSON either way;
      // with no checks yet it exits 1 with "no checks reported".
      const r = await exec("gh", ["pr", "checks", pr, "--json", "name,bucket"], { cwd: this.repoDir });
      let checks: { name: string; bucket: string }[] | null = null;
      try {
        const parsed = JSON.parse(r.stdout);
        if (Array.isArray(parsed)) checks = parsed;
      } catch {
        // Not JSON: an error message, handled below.
      }
      let outcome: ChecksResult | null = null;
      if (checks?.length) outcome = checksOutcome(checks);
      else if (!checks && !/no checks reported/i.test(r.output)) throw new Error(`gh pr checks failed: ${lastLines(r.output, 10)}`);
      else if (Date.now() - start > this.noChecksMs) return { green: true, failing: [], summary: `no checks reported in ${Math.round(this.noChecksMs / 60_000)} minutes` };
      if (outcome) return outcome;
      if (Date.now() - start > timeoutMs) return { green: false, failing: [], summary: `CI still pending after ${Math.round(timeoutMs / 60_000)} minutes` };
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
