// RUN-23: an agent cut short (a stop, a task moved, a killed runner) still records what it spent, on
// its skipped stage, in the run's total and for the budgets (D85). Its tokens come from its streamed
// assistant messages (SdkAgents, test/sdk-agents.test.ts) or, after a kill, from its session's
// transcript; the cost is estimated from list prices.
import { afterEach, describe, expect, it } from "vitest";
import { interruptedUsage, queryTotals } from "../src/agents/session-usage.js";
import { estimateCostUsd, priceFor, UNKNOWN_MODEL } from "../src/agents/token-prices.js";
import { UsageTally } from "../src/agents/usage-tally.js";
import { harness, stageLines, type Harness } from "./harness.js";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const runsOf = async (ref: string) => h!.svc.services.runs.listForTask({ task: ref });

/** An agent's assistant messages as the SDK streams them: msg_1 once per content block, its output growing. */
function streamed(): UsageTally {
  const t = new UsageTally();
  t.add({ id: "msg_1", model: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5000, cache_creation_input_tokens: 2000 } });
  t.add({ id: "msg_1", model: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 400, cache_read_input_tokens: 5000, cache_creation_input_tokens: 2000 } });
  t.add({ id: "msg_2", model: "claude-opus-5-5", usage: { input_tokens: 5, output_tokens: 1000, cache_read_input_tokens: 8000, cache_creation_input_tokens: 500 } });
  return t;
}
// 15 input at $4, 1,400 output at $20, 13,000 cache reads at $0.20 and 2,500 cache writes at $5 per million.
const COST = (15 * 4 + 1400 * 20 + 13000 * 0.2 + 2500 * 5) / 1_000_000;

describe("units", () => {
  it("a tally keeps each message once, at its highest counts, and estimates its cost", () => {
    expect(streamed().totals()).toEqual({ tokens: { input_tokens: 15, output_tokens: 1400, cache_read_input_tokens: 13000, cache_creation_input_tokens: 2500 }, costUsd: expect.closeTo(COST, 9), model: "claude-opus-5-5" });
    const t = new UsageTally();
    t.add({ type: "text" });
    t.add(null);
    expect(t.empty).toBe(true);
  });

  it("prices by model, the dearest row for an unknown one, and hour-long cache writes at twice the input", () => {
    expect(priceFor("claude-opus-5-5").input).toBe(4);
    expect(priceFor("claude-opus-4-8").input).toBe(5);
    expect(priceFor("claude-sonnet-5-5").input).toBe(2);
    expect(priceFor("something-new")).toBe(UNKNOWN_MODEL);
    expect(estimateCostUsd("claude-opus-5-5", { cache_creation_input_tokens: 1_000_000, cache_creation_1h_input_tokens: 400_000 })).toBeCloseTo(0.6 * 5 + 0.4 * 8);
  });

  it("a query's totals: a new session's reported cost as is; a resumed one at least what it had plus the estimate", () => {
    const tally = streamed().totals();
    expect(queryTotals(null, { usage: { output_tokens: 1000 }, totalCostUsd: 0.2 }, tally)).toMatchObject({ output_tokens: 1400, total_cost_usd: 0.2 });
    // Cut short: no result, the streamed messages alone.
    expect(queryTotals({ output_tokens: 600, total_cost_usd: 1 }, null, tally)).toMatchObject({ output_tokens: 2000, total_cost_usd: expect.closeTo(1 + COST, 9) });
    // Resumed after a cut-short query: the SDK's total left that query out, so the estimate floors it.
    expect(queryTotals({ total_cost_usd: 1 }, { usage: {}, totalCostUsd: 0.9 }, tally).total_cost_usd).toBeCloseTo(1 + COST, 9);
    expect(queryTotals({ total_cost_usd: 1 }, { usage: {}, totalCostUsd: 2 }, tally).total_cost_usd).toBe(2);
  });

  it("an interrupted stage from its transcript: what the transcript adds to the session's record", () => {
    const transcript = streamed().totals();
    expect(interruptedUsage(null, transcript)).toMatchObject({ output_tokens: 1400, total_cost_usd: expect.closeTo(COST, 9) });
    const u = interruptedUsage({ input_tokens: 15, output_tokens: 400, cache_read_input_tokens: 13000, cache_creation_input_tokens: 2500, total_cost_usd: 1 }, transcript);
    expect(u).toMatchObject({ output_tokens: 1400, cache_read_input_tokens: 13000, total_cost_usd: expect.closeTo(1 + (1000 * 20) / 1_000_000, 9) });
  });
});

describe("end to end", () => {
  it("an agent stopped mid-build records what it streamed on its skipped stage and in the run's total", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    // What SdkAgents returns for a query aborted after streaming these messages.
    h.agents.builds.push({ ok: false, aborted: true, error: "aborted by user", usage: queryTotals(null, null, streamed().totals()) });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(stageLines(run!).slice(0, 3)).toEqual(["prepare succeeded", "build skipped", "build succeeded"]);
    expect(run!.stages[1]!.usage).toMatchObject({ output_tokens: 1400, cost_usd: expect.closeTo(COST, 6) });
    // The resumed build adds to the session's totals (the fake agent: 50 output tokens, $0.50 more).
    expect(h.agents.buildRequests[1]!.priorUsage).toMatchObject({ output_tokens: 1400 });
    expect(run!.stages[2]!.usage).toMatchObject({ output_tokens: 1450, cost_usd: expect.closeTo(0.5 + COST, 6) });
    // The build session once (at its highest) and the review's session.
    expect(run!.usage).toMatchObject({ output_tokens: 1500, cost_usd: expect.closeTo(1 + COST, 6) });
  });

  it("the budgets count a stopped agent's spend", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 0.03;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.agents.builds.push({ ok: false, aborted: true, error: "aborted by user", usage: queryTotals(null, null, streamed().totals()) });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build skipped"]);
    expect(h.agents.buildRequests).toHaveLength(1);
    expect((await h.svc.services.tasks.getTask({ task: "WEB-1" })).comments.at(-1)!.body).toContain("budget per run reached");
  });

  it("a stage a killed runner left running is closed with what its session's transcript says it spent", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    await h.deps.api.startStage(opened.id, { stage: "prepare", status: "succeeded" });
    await h.deps.api.updateRun(opened.id, { build_session_id: "ses-old" });
    await h.deps.api.startStage(opened.id, { stage: "build", session_id: "ses-old" });
    h.repo.worktrees.add("WEB-1");
    h.agents.transcripts.set("ses-old", streamed().totals());

    const fresh = h.restart();
    await fresh.register();
    await fresh.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect(run!.stages[1]).toMatchObject({ status: "skipped", summary: "interrupted by a restart", usage: { output_tokens: 1400, cost_usd: expect.closeTo(COST, 6) } });
    expect(h.agents.buildRequests[0]).toMatchObject({ resume: "ses-old", priorUsage: { output_tokens: 1400 } });
    expect(run!.usage.output_tokens).toBe(1500);
  });

  it("a transcript that can't be read closes the stage without usage, as before", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    await h.deps.api.startStage(opened.id, { stage: "prepare", status: "succeeded" });
    await h.deps.api.updateRun(opened.id, { build_session_id: "ses-old" });
    await h.deps.api.startStage(opened.id, { stage: "build", session_id: "ses-old" });
    h.repo.worktrees.add("WEB-1");
    h.agents.sessionUsage = async () => {
      throw new Error("EACCES");
    };
    const fresh = h.restart();
    await fresh.register();
    await fresh.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.stages[1]).toMatchObject({ status: "skipped", usage: { output_tokens: 0, cost_usd: 0 } });
    expect(run!.status).toBe("merged");
  });
});
