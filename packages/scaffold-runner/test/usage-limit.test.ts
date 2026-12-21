// RUN-26: an agent that meets the account's usage limit leaves its stage to be resumed and pauses
// the runner until the limit resets, rather than parking the task with a question nobody can answer
// (run 1 of RUN-25: the review agent got "You've hit your 5-hour limit", and the task was parked).
import { afterEach, describe, expect, it } from "vitest";
import type { AgentResult, Agents } from "../src/agents/agents.js";
import { DEFAULT_LIMIT_PAUSE_MS, PausingAgents, UsagePause, isLimitText, resetFromText } from "../src/agents/usage-limit.js";
import type { Log } from "../src/log.js";
import { harness, stageLines, type Harness } from "./harness.js";

const LINE = "You've hit your 5-hour limit · resets 2:40am (UTC)";
const START = Date.parse("2026-12-21T00:00:00.000Z");
const RESET = "2026-12-21T02:40:00.000Z";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const recording = () => {
  const lines: string[] = [];
  const log: Log = { info: (l) => lines.push(l), error: (l) => lines.push(`ERROR ${l}`) };
  return { lines, log };
};

describe("a usage limit, end to end", () => {
  it("leaves the review to resume, pauses claiming and driving until the reset, then resumes the stage", async () => {
    h = await harness();
    const { svc } = h;
    const { lines, log } = recording();
    h.deps.log = log;
    h.deps.config.concurrency = 2;
    // WEB-2 becomes ready only once the runner is paused, to show it isn't claimed then.
    await svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    let t = START;
    const runner = h.restart(() => t);
    await runner.register();
    h.agents.reviews.push({ ok: false, structured: null, error: `usage limit: ${LINE}`, limit: { message: LINE, resetsAt: RESET } });
    await runner.tick();

    let [run] = await svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("active");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review skipped"]);
    expect(run!.stages[3]!.summary).toBe(`usage limit: ${LINE} (resets ${RESET})`);
    // Not parked: no question, the task still in progress and leased.
    let web1 = await svc.services.tasks.getTask({ task: "WEB-1" });
    expect(web1.status_category).toBe("in_progress");
    expect(web1.comments.some((c) => c.kind === "question" || c.body.includes("parked"))).toBe(false);
    expect(runner.pause.until).toBe(RESET);

    // An hour on, still paused: nothing driven, no agent started, WEB-2 not claimed.
    await svc.services.taskWrites.updateTask({ task: "WEB-2", status: "todo" });
    t += 60 * 60_000;
    const asked = h.agents.requests.length;
    await runner.tick();
    expect(h.agents.requests.length).toBe(asked);
    expect(await svc.services.runs.listForTask({ task: "WEB-2" })).toEqual([]);
    expect(stageLines((await svc.services.runs.listForTask({ task: "WEB-1" }))[0]!)).toHaveLength(4);

    // Past the reset: the review runs again and the run is handed off; WEB-2 is claimed beside it.
    t = Date.parse(RESET) + 1000;
    h.agents.decisions.push({ structured: { decision: "parallel", reason: "Different forms." } });
    await runner.tick();
    [run] = await svc.services.runs.listForTask({ task: "WEB-1" });
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review skipped", "review succeeded", "hand-off succeeded"]);
    expect(run!.status).toBe("waiting");
    expect(h.agents.reviewRequests.filter((r) => r.prompt.includes("WEB-1"))).toHaveLength(2);
    web1 = await svc.services.tasks.getTask({ task: "WEB-1" });
    expect(web1.comments.some((c) => c.kind === "question")).toBe(false);
    expect((await svc.services.runs.listForTask({ task: "WEB-2" })).length).toBe(1);
    // The pause logged once as it started and once as it ended.
    expect(lines.filter((l) => l.startsWith("usage limit"))).toEqual([`usage limit: ${LINE}; claiming and driving nothing until ${RESET}`, "usage limit reset; resuming"]);
  });

  it("a build that meets a limit without a reset time is resumed in its session after the default pause", async () => {
    h = await harness();
    let t = START;
    const runner = h.restart(() => t);
    await runner.register();
    h.agents.builds.push({ sessionId: "ses-b", ok: false, structured: null, limit: { message: "usage limit reached", resetsAt: null } });
    await runner.tick();
    let [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build skipped"]);
    expect(run!.stages[1]!.summary).toBe("usage limit: usage limit reached");
    expect(runner.pause.until).toBe(new Date(START + DEFAULT_LIMIT_PAUSE_MS).toISOString());
    t += DEFAULT_LIMIT_PAUSE_MS + 1;
    await runner.tick();
    [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(stageLines(run!).slice(0, 3)).toEqual(["prepare succeeded", "build skipped", "build succeeded"]);
    expect(h.agents.buildRequests[1]!.resume).toBe("ses-b");
    expect(run!.status).toBe("waiting");
  });

  it("a decision agent that meets a limit leaves the run unparked, to ask again after the reset", async () => {
    h = await harness();
    let t = START;
    const runner = h.restart(() => t);
    await runner.register();
    h.agents.builds.push({ structured: { status: "blocked", summary: "Which form?" } });
    h.agents.decisions.push({ ok: false, structured: null, limit: { message: LINE, resetsAt: RESET } });
    await runner.tick();
    let [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("active");
    t = Date.parse(RESET) + 1;
    h.agents.decisions.push({ structured: { decision: "park", reason: "The task needs to say which form." } });
    await runner.tick();
    [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("parked");
    expect(h.agents.decisionRequests).toHaveLength(2);
    // This park is the person's call: a question.
    const last = (await h.svc.services.tasks.getTask({ task: "WEB-1" })).comments.at(-1)!;
    expect(last.kind).toBe("question");
    expect(last.body).toContain("Answer here");
  });
});

describe("a usage limit, review of PR #135", () => {
  it("keeps renewing the lease of a run the pause holds between steps, and only during the pause", async () => {
    h = await harness();
    let t = START;
    const runner = h.restart(() => t);
    await runner.register();
    const claims: string[] = [];
    const api = h.deps.api;
    const claim = api.claimTask.bind(api);
    api.claimTask = async (ref, minutes) => (claims.push(ref), claim(ref, minutes));
    h.agents.reviews.push({ ok: false, structured: null, limit: { message: LINE, resetsAt: RESET } });
    await runner.tick();
    expect(runner.driving).toEqual([]);
    // Two hours and a half into the pause, past the 120-minute lease: each renewal claims WEB-1 again.
    for (let i = 0; i < 15; i++) {
      t += 10 * 60_000;
      claims.length = 0;
      await runner.renewLeases();
      expect(claims).toEqual(["WEB-1"]);
    }
    const web1 = await h.svc.services.tasks.getTask({ task: "WEB-1" });
    expect(web1.lease_owner).toBe("sandbox-bot");
    // Once the pause is over the held run is the pipeline's again; nothing is renewed for it outside a drive.
    t = Date.parse(RESET) + 1;
    claims.length = 0;
    await runner.renewLeases();
    expect(claims).toEqual([]);
  });

  it("resumes a follow-up a limit stopped with its own findings, and counts it once against the retry limit", async () => {
    h = await harness();
    let t = START;
    const runner = h.restart(() => t);
    await runner.register();
    h.agents.reviews.push({ structured: { findings: [{ title: "Missing hint", severity: "high", file: "src/a.ts", line: 3, detail: "Add a hint." }] } });
    // The build goes through; the findings follow-up meets the limit before its prompt reaches the session.
    h.agents.builds.push({}, { ok: false, structured: null, limit: { message: LINE, resetsAt: RESET } });
    await runner.tick();
    let [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(stageLines(run!).slice(-1)).toEqual(["follow-up skipped"]);
    expect(run!.stages.at(-1)!.summary).toBe(`findings: usage limit: ${LINE} (resets ${RESET})`);
    t = Date.parse(RESET) + 1;
    await runner.tick();
    [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review failed", "follow-up skipped", "follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    // The resumed follow-up got the findings again, not "carry on".
    const resumed = h.agents.buildRequests[2]!;
    expect(resumed.prompt).toContain("Missing hint");
    expect(run!.stages[5]!.summary).toMatch(/^findings: /);
  });

  it("a follow-up agent that stops as blocked parks the task with a question", async () => {
    h = await harness();
    h.agents.reviews.push({ structured: { findings: [{ title: "Missing hint", severity: "high", file: "src/a.ts", line: 3, detail: "Add a hint." }] } });
    h.agents.builds.push({}, { structured: { status: "blocked", summary: "The finding contradicts the spec: which wins?" } });
    await h.runner.tick();
    const [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("parked");
    const last = (await h.svc.services.tasks.getTask({ task: "WEB-1" })).comments.at(-1)!;
    expect(last.kind).toBe("question");
    expect(last.body).toContain("which wins?");
    expect(last.body).toContain("Answer here");
  });
});

describe("usage limit units", () => {
  it("reads the limit line and its reset time", () => {
    expect(isLimitText(LINE)).toBe(true);
    expect(isLimitText("Claude AI usage limit reached|1798000000")).toBe(true);
    expect(isLimitText("I fixed the rate limit handling in the login form.")).toBe(false);
    // Another service's rate limit isn't the account's limit (review of PR #135).
    expect(isLimitText("Blocked: GitHub API rate limit exceeded")).toBe(false);
    expect(isLimitText("usage limit reached on the npm registry")).toBe(false);
    expect(isLimitText('{"type":"error","error":{"type":"usage_limit_reached"}}')).toBe(true);
    expect(resetFromText(LINE, START)).toBe(RESET);
    // A time already past today is tomorrow's.
    expect(resetFromText(LINE, Date.parse("2026-12-21T03:00:00.000Z"))).toBe("2026-12-22T02:40:00.000Z");
    expect(resetFromText("resets 14:05", START)).toBe("2026-12-21T14:05:00.000Z");
    expect(resetFromText("resets 12am (UTC)", Date.parse("2026-12-21T01:00:00.000Z"))).toBe("2026-12-22T00:00:00.000Z");
    expect(resetFromText("resets 3pm (Europe/Paris)", START)).toBeNull();
    expect(resetFromText("usage limit reached", START)).toBeNull();
  });

  it("PausingAgents pauses on a limit, and starts no agent while paused", async () => {
    let t = START;
    const pause = new UsagePause(() => t);
    const calls: string[] = [];
    const replies: Partial<AgentResult>[] = [{ limit: { message: LINE, resetsAt: RESET } }, {}];
    const inner: Agents = {
      run: async (req) => (calls.push(req.prompt), { sessionId: "s", model: null, ok: true, aborted: false, error: null, text: "", structured: null, usage: {}, ...replies.shift() }),
      abort: () => {},
      sessionUsage: async () => null,
    };
    const agents = new PausingAgents(inner, pause);
    expect((await agents.run({ prompt: "a", model: "m" })).limit).toBeTruthy();
    const held = await agents.run({ prompt: "b", model: "m", resume: "ses-x", priorUsage: { total_cost_usd: 1 } });
    expect(held).toMatchObject({ ok: false, aborted: false, sessionId: "ses-x", limit: { resetsAt: RESET }, usage: { total_cost_usd: 1 } });
    expect(calls).toEqual(["a"]);
    t = Date.parse(RESET);
    expect(pause.active).toBe(false);
    expect((await agents.run({ prompt: "c", model: "m" })).ok).toBe(true);
    expect(calls).toEqual(["a", "c"]);
  });
});
