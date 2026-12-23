// RUN-5: the runner's pure parts: settings, the Claude token, usage totals, review effort, prompts,
// findings and CI outcomes.
import { describe, expect, it } from "vitest";
import { readClaudeToken } from "../src/config/claude-token.js";
import { readRunnerConfig } from "../src/config/runner-config.js";
import { priorSessionUsage, sessionTotals } from "../src/agents/session-usage.js";
import { reviewEffort } from "../src/review/review-effort.js";
import { namedDocs } from "../src/prompts/named-docs.js";
import { ALREADY_DONE_NOTE, BUILD_REPLY_SCHEMA, buildPrompt, buildReply } from "../src/prompts/build-prompt.js";
import { parkText } from "../src/run/park.js";
import { withoutTags } from "../src/run/stage-summaries.js";
import { findingsComment, reviewFindings } from "../src/review/findings.js";
import { GhCli, MAX_FAILED_CHECK_POLLS, checksOutcome } from "../src/github/gh-cli.js";
import { commandEnv, exec } from "../src/exec.js";

describe("readClaudeToken", () => {
  const files = (map: Record<string, string>) => (p: string) => {
    if (!(p in map)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return map[p]!;
  };
  it("reads the file CLAUDE_CODE_OAUTH_TOKEN_FILE names, then the default file, then the variable", () => {
    expect(readClaudeToken({ CLAUDE_CODE_OAUTH_TOKEN_FILE: "/t", CLAUDE_CODE_OAUTH_TOKEN: "env" }, files({ "/t": "tok\n" }))).toEqual({ token: "tok", source: "file /t" });
    expect(readClaudeToken({ CLAUDE_CODE_OAUTH_TOKEN: "env" }, files({}))).toEqual({ token: "env", source: "CLAUDE_CODE_OAUTH_TOKEN" });
  });
  it("fails on a named file it can't read, and when there is no token, without printing one", () => {
    expect(() => readClaudeToken({ CLAUDE_CODE_OAUTH_TOKEN_FILE: "/missing", CLAUDE_CODE_OAUTH_TOKEN: "secret" }, files({}))).toThrow(/names \/missing, which can't be read \(ENOENT\)/);
    expect(() => readClaudeToken({}, files({}))).toThrow(/No Claude token/);
  });
  it("keeps the token out of the commands' environment", () => {
    expect(commandEnv({ CLAUDE_CODE_OAUTH_TOKEN: "x", PATH: "/bin" })).toEqual({ PATH: "/bin" });
  });
});

describe("readRunnerConfig", () => {
  it("falls back to the sandbox's MCP connection and D76's defaults", () => {
    const c = readRunnerConfig({ SANDBOX_TASKER_MCP_URL: "http://host:4318/mcp", SANDBOX_TASKER_TOKEN: "t" }, "/repo");
    expect(c).toMatchObject({ name: "sandbox", scaffoldUrl: "http://host:4318", scaffoldToken: "t", repoDir: "/repo", retryLimit: 2, reviewEffort: null, buildModel: "opus", briefing: true, concurrency: 1 });
  });
  it("takes SCAFFOLD_RUNNER_* settings and names a bad one", () => {
    const c = readRunnerConfig({ SCAFFOLD_RUNNER_URL: "http://s/", SCAFFOLD_RUNNER_TOKEN: "t", SCAFFOLD_RUNNER_NAME: "box", SCAFFOLD_RUNNER_REVIEW_EFFORT: "high", SCAFFOLD_RUNNER_BRIEFING: "off", SCAFFOLD_RUNNER_RETRY_LIMIT: "1" });
    expect(c).toMatchObject({ scaffoldUrl: "http://s", name: "box", reviewEffort: "high", briefing: false, retryLimit: 1 });
    expect(() => readRunnerConfig({ SCAFFOLD_RUNNER_URL: "http://s", SCAFFOLD_RUNNER_TOKEN: "t", SCAFFOLD_RUNNER_RETRY_LIMIT: "x" })).toThrow(/SCAFFOLD_RUNNER_RETRY_LIMIT is "x"/);
    expect(readRunnerConfig({ SCAFFOLD_RUNNER_URL: "http://s", SCAFFOLD_RUNNER_TOKEN: "t", SCAFFOLD_RUNNER_CONCURRENCY: "3" }).concurrency).toBe(3);
    expect(() => readRunnerConfig({ SCAFFOLD_RUNNER_URL: "http://s", SCAFFOLD_RUNNER_TOKEN: "t", SCAFFOLD_RUNNER_CONCURRENCY: "4" })).toThrow(/SCAFFOLD_RUNNER_CONCURRENCY is "4"; use a whole number from 1 to 3/);
    expect(() => readRunnerConfig({})).toThrow(/SCAFFOLD_RUNNER_URL/);
  });
});

describe("session usage", () => {
  it("adds a resumed query's tokens to the session's and takes the session's cost as reported", () => {
    const prior = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, total_cost_usd: 0.14 };
    expect(sessionTotals(prior, { input_tokens: 2, output_tokens: 34, cache_read_input_tokens: 16, cache_creation_input_tokens: 3 }, 0.147)).toEqual({
      input_tokens: 12,
      output_tokens: 39,
      cache_read_input_tokens: 116,
      cache_creation_input_tokens: 23,
      total_cost_usd: 0.147,
    });
  });
  it("reads a session's prior spend from the run's stages, each field's highest value", () => {
    const u = (n: number) => ({ input_tokens: n, output_tokens: n, cache_read_tokens: n, cache_write_tokens: n, cost_usd: n / 100 });
    expect(priorSessionUsage([{ session_id: "a", usage: u(5) }, { session_id: "b", usage: u(50) }, { session_id: "a", usage: u(9) }], "a")).toMatchObject({ input_tokens: 9, total_cost_usd: 0.09 });
    expect(priorSessionUsage([], "a")).toBeNull();
  });
});

describe("reviewEffort", () => {
  it("is medium, high for storage, migrations, auth or permissions, low for a re-review", () => {
    expect(reviewEffort(["packages/scaffold-web/src/App.tsx"], false)).toBe("medium");
    expect(reviewEffort(["packages/runner-core/src/db/migrations/0003_x.ts"], false)).toBe("high");
    expect(reviewEffort(["packages/scaffold-server/src/auth.ts"], false)).toBe("high");
    expect(reviewEffort(["packages/tasker-core/src/entities/task/task.repository.ts"], false)).toBe("high");
    expect(reviewEffort(["packages/scaffold-server/src/auth.ts"], true)).toBe("low");
    expect(reviewEffort(["a.ts"], false, "high")).toBe("high");
  });
});

describe("prompts", () => {
  it("names the decisions and docs a description names, CLAUDE.md files left out", () => {
    expect(namedDocs("runner.md §5; decisions D72, D76 (3); see docs/suite/runner.md and packages/x/CLAUDE.md; Q10. Not RUN-5.")).toEqual(["runner.md", "D72", "D76", "docs/suite/runner.md", "Q10"]);
  });
  it("keeps the build prompt short, the briefing after it", () => {
    const p = buildPrompt({ ref: "WEB-1", worktree: "/r/.worktrees/WEB-1", branch: "WEB-1-x", description: "See D12.", bodyFile: "/s/pr.md", briefing: "# Briefing" });
    expect(p.split("\n\n")[1]).toBe("# Briefing");
    expect(p).toContain("docs/task-workflow.md");
    expect(p).toContain("Design notes and decisions the task names: D12.");
    expect(p).toContain("/s/pr.md");
  });
  it("treats a malformed build answer as blocked", () => {
    expect(buildReply({ status: "done", summary: "ok" })).toEqual({ status: "done", summary: "ok", disputed: [] });
    expect(buildReply("nonsense").status).toBe("blocked");
  });
  it("offers already_done in the build answer and prompt (RUN-29)", () => {
    expect(BUILD_REPLY_SCHEMA.properties.status.enum).toContain("already_done");
    expect(buildReply({ status: "already_done", summary: "Merged by WEB-3." })).toMatchObject({ status: "already_done", summary: "Merged by WEB-3." });
    const p = buildPrompt({ ref: "WEB-1", worktree: "/w", branch: "b", description: null, bodyFile: "/s/pr.md", briefing: null });
    expect(p).toContain(ALREADY_DONE_NOTE);
    // Not on a later attempt, whose earlier work is unmerged.
    expect(buildPrompt({ ref: "WEB-1", worktree: "/w", branch: "b", description: null, bodyFile: "/s/pr.md", briefing: null, earlier: "https://github.com/acme/web/pull/1" })).not.toContain(ALREADY_DONE_NOTE);
  });
});

describe("park comments (RUN-29)", () => {
  it("leaves the runner's internal tags out of text for the person", () => {
    expect(withoutTags("build failed: briefing: yes; blocked: Two.")).toBe("build failed: blocked: Two.");
    expect(withoutTags("briefing: no; agent error: x")).toBe("agent error: x");
    expect(withoutTags("build failed: resumed; blocked: x")).toBe("build failed: blocked: x");
    expect(withoutTags("the briefing: yes; said so")).toBe("the briefing: yes; said so");
  });

  it("shows each piece of text once: the short heading over the detail, or the reason alone", () => {
    expect(parkText("build failed: briefing: yes; blocked: Long answer…", "The build agent stopped: Long answer in full.", "build failed: the build agent answered blocked")).toEqual({
      heading: "build failed: the build agent answered blocked",
      detail: "The build agent stopped: Long answer in full.",
    });
    // Without a detail (notes lost) the reason is the heading, without its tags.
    expect(parkText("build failed: briefing: yes; blocked: Answer.", undefined, "build failed: the build agent answered blocked")).toEqual({ heading: "build failed: blocked: Answer.", detail: null });
    // A detail the heading holds already isn't repeated.
    expect(parkText("check failed: no PR to hand off", "no PR to hand off")).toEqual({ heading: "check failed: no PR to hand off", detail: null });
  });
});

describe("findings", () => {
  it("reads the review answer and posts it readable, with the JSON underneath", () => {
    const f = reviewFindings({ findings: [{ title: "Bug", severity: "urgent", detail: "d", line: 2.5 }, { nope: 1 }] });
    expect(f).toEqual([{ title: "Bug", severity: "medium", detail: "d" }]);
    expect(reviewFindings({})).toBeNull();
    expect(findingsComment(f!, "medium", "run 1 of WEB-1")).toContain("1 finding.");
    expect(findingsComment([], "low", "run 1 of WEB-1")).toBe("**Runner review** (low, run 1 of WEB-1): no findings.");
  });
});

describe("checksOutcome", () => {
  it("waits while a check run hasn't completed, then is green or red with the failing names", () => {
    expect(checksOutcome([{ name: "test", status: "in_progress", conclusion: null }, { name: "docker", status: "completed", conclusion: "success" }])).toBeNull();
    expect(checksOutcome([{ name: "test", status: "completed", conclusion: "success" }, { name: "docker", status: "completed", conclusion: "skipped" }])).toEqual({ green: true, failing: [], summary: "CI green: 1 check passed" });
    expect(checksOutcome([{ name: "test", status: "completed", conclusion: "failure" }, { name: "docker", status: "completed", conclusion: "cancelled" }])).toMatchObject({ green: false, failing: ["test", "docker"], summary: "CI red: test, docker" });
  });
});

describe("GhCli.waitForChecks", () => {
  /** A GhCli whose `gh api` answers come from a list (an Error entry throws), polling without delay. */
  class ScriptedGh extends GhCli {
    calls = 0;
    constructor(private readonly answers: (string | Error)[]) {
      super("/repo", 0);
    }
    protected override async gh(): Promise<string> {
      const a = this.answers[Math.min(this.calls++, this.answers.length - 1)]!;
      if (a instanceof Error) throw a;
      return a;
    }
  }
  const green = JSON.stringify([{ name: "test", status: "completed", conclusion: "success" }]);
  const pending = JSON.stringify([{ name: "test", status: "in_progress", conclusion: null }]);

  it("rides out failed polls and reads CI once gh answers again", async () => {
    const gh = new ScriptedGh([pending, new Error("gh api failed: HTTP 502"), new Error("gh api failed: HTTP 502"), green]);
    expect(await gh.waitForChecks("abc", 60_000)).toMatchObject({ green: true });
    expect(gh.calls).toBe(4);
  });

  it(`gives up after ${MAX_FAILED_CHECK_POLLS} failed polls in a row`, async () => {
    const gh = new ScriptedGh([new Error("gh api failed: HTTP 502")]);
    await expect(gh.waitForChecks("abc", 60_000)).rejects.toThrow(`CI couldn't be read ${MAX_FAILED_CHECK_POLLS} times in a row`);
  });
});

describe.skipIf(process.platform === "win32")("exec timeouts", () => {
  it("stops the command's whole process group, so a grandchild holding the pipes can't hang it", async () => {
    const started = Date.now();
    const r = await exec("sh", ["-c", "sleep 30 & sleep 30; wait"], { timeoutMs: 200 });
    expect(r.timedOut).toBe(true);
    expect(r.code).toBeNull();
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("kills what ignores SIGTERM after the grace period and closes its pipes", async () => {
    const started = Date.now();
    const r = await exec("sh", ["-c", "trap '' TERM; sleep 30 & sleep 30; wait"], { timeoutMs: 200, killGraceMs: 300 });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
