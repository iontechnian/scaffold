// RUN-12 (docs/suite/runner.md §7, decisions.md D85): a runner reports its budgets when it registers;
// the usage summary gives each runner's spend over the last 5 hours and 7 days, its budgets, its open
// runs' and their tasks' spend, and the total. Only `Date` is faked, so the drivers keep their timers.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { RUNNER_PROCESS_SETTINGS, registerRunnerShape, runnerModule, usageSince, type UsageRow } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (cleanups.length) await cleanups.pop()!();
});

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-17T12:00:00.000Z");
const at = (ms: number) => vi.useFakeTimers({ toFake: ["Date"], now: ms });

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
  const issue = async (actor: string) => (await svc.authenticate((await s.tokens.createToken({ actor, kind: "agent", role: "member" })).token))!;
  return { svc, issue };
}

describe("a runner's budgets", () => {
  it("are stored as it registers them, shown on the runner, and a change is logged", async () => {
    const { svc, issue } = await open();
    const bot = await issue("sandbox-bot");
    expect(await bot.services.runners.register({ name: "sandbox-1", version: "0.1.0" })).toMatchObject({ run_budget_usd: null, task_budget_usd: null });
    expect(await bot.services.runners.register({ name: "sandbox-1", version: "0.1.0", run_budget_usd: 2.5, task_budget_usd: 10 })).toMatchObject({ run_budget_usd: 2.5, task_budget_usd: 10 });
    expect(await svc.services.runners.get("sandbox-1")).toMatchObject({ run_budget_usd: 2.5, task_budget_usd: 10 });
    // Registering without them again means the runner has none now.
    expect(await bot.services.runners.register({ name: "sandbox-1", version: "0.1.0", task_budget_usd: 10 })).toMatchObject({ run_budget_usd: null, task_budget_usd: 10 });
    await bot.services.runners.register({ name: "sandbox-2", version: "0.1.0", run_budget_usd: 1 });
    const summaries = (await svc.services.activity.getActivity({ limit: 50 })).entries.filter((e) => e.action === "runner_registered").map((e) => e.summary);
    expect(summaries).toEqual(
      expect.arrayContaining([
        "sandbox-bot registered runner sandbox-1 again (run_budget_usd none -> 2.5, task_budget_usd none -> 10)",
        "sandbox-bot registered runner sandbox-1 again (run_budget_usd 2.5 -> none)",
        "sandbox-bot registered runner sandbox-2 (version 0.1.0, budget $1.00 per run)",
      ]),
    );
    // The routes take only amounts above zero.
    expect(z.object(registerRunnerShape).safeParse({ name: "sandbox-1", version: "0.1.0", run_budget_usd: 0 }).success).toBe(false);
  });
});

describe("the usage summary", () => {
  it("gives each runner's spend over 5 hours and 7 days, its open runs' and their tasks' spend, and the total", async () => {
    const { svc, issue } = await open();
    const bot = (await issue("sandbox-bot")).services;
    const other = (await issue("other-bot")).services;
    at(NOW - 8 * 24 * HOUR);
    await bot.runners.register({ name: "sandbox-1", version: "0.1.0", run_budget_usd: 2, task_budget_usd: 5 });
    await other.runners.register({ name: "sandbox-2", version: "0.1.0" });
    await svc.services.runnerSpaces.assign("sandbox-1", "WEB");
    await svc.services.runnerSpaces.assign("sandbox-2", "WEB");
    // Attempt 1, eight days ago: $1.00, outside both windows; it still counts for the task.
    const first = await bot.runs.open("sandbox-1", { task: "WEB-1" });
    await bot.runStages.start(first.id, { stage: "build", session_id: "sA", status: "succeeded", usage: { input_tokens: 100, total_cost_usd: 1 } });
    await bot.runs.update(first.id, { status: "parked", reason: "stuck" });
    // Attempt 2, two days ago: a build ($0.50) and a decision without a session ($0.10).
    at(NOW - 48 * HOUR);
    const second = await bot.runs.open("sandbox-1", { task: "WEB-1" });
    const build = await bot.runStages.start(second.id, { stage: "build", session_id: "sB", status: "succeeded", usage: { input_tokens: 1000, total_cost_usd: 0.5 } });
    await bot.runDecisions.record(second.id, { point: "review_finding", decision: "defer", reason: "later", usage: { input_tokens: 10, total_cost_usd: 0.1 } });
    // An hour ago: the build session resumed (now $0.80 in all), and a review ($0.30).
    at(NOW - HOUR);
    await bot.runStages.start(second.id, { stage: "follow-up", session_id: "sB", status: "succeeded", usage: { input_tokens: 1600, total_cost_usd: 0.8 } });
    await bot.runStages.start(second.id, { stage: "review", session_id: "sR", status: "succeeded", usage: { input_tokens: 300, total_cost_usd: 0.3 } });
    // The other runner, three hours ago: $0.25 on WEB-2, ended.
    at(NOW - 3 * HOUR);
    const theirs = await other.runs.open("sandbox-2", { task: "WEB-2" });
    await other.runStages.start(theirs.id, { stage: "build", session_id: "sC", status: "succeeded", usage: { output_tokens: 5, total_cost_usd: 0.25 } });
    await other.runs.update(theirs.id, { status: "parked", reason: "stuck" });
    expect(build.seq).toBe(1);

    at(NOW);
    const sum = await svc.services.usage.summary();
    expect(sum.at).toBe(new Date(NOW).toISOString());
    expect(sum.windows).toEqual([
      { key: "5h", hours: 5, since: new Date(NOW - 5 * HOUR).toISOString() },
      { key: "7d", hours: 168, since: new Date(NOW - 168 * HOUR).toISOString() },
    ]);
    const [mine, theirsUsage] = sum.runners;
    expect(mine).toMatchObject({ runner: { name: "sandbox-1", link: "runner://sandbox-1" }, run_budget_usd: 2, task_budget_usd: 5 });
    // 5 hours: the resumed session's $0.30 more and the review's $0.30. 7 days: the build's $0.50 and the decision's $0.10 as well.
    expect(mine!.usage["5h"].cost_usd).toBeCloseTo(0.6);
    expect(mine!.usage["5h"].input_tokens).toBe(600 + 300);
    expect(mine!.usage["7d"].cost_usd).toBeCloseTo(1.2);
    expect(mine!.open_runs).toEqual([{ run: second.id, task_id: second.task.id, run_usd: expect.closeTo(1.2), task_usd: expect.closeTo(2.2) }]);
    expect(theirsUsage).toMatchObject({ runner: { name: "sandbox-2" }, run_budget_usd: null, task_budget_usd: null, open_runs: [] });
    expect(theirsUsage!.usage["5h"].cost_usd).toBeCloseTo(0.25);
    expect(sum.total["5h"].cost_usd).toBeCloseTo(0.85);
    expect(sum.total["7d"].cost_usd).toBeCloseTo(1.45);
    // The run's own usage is what the summary gives as its spend.
    expect((await svc.services.runs.get(second.id)).usage.cost_usd).toBeCloseTo(1.2);
  });

  it("is empty without runners", async () => {
    const { svc } = await open();
    const sum = await svc.services.usage.summary();
    expect(sum.runners).toEqual([]);
    expect(sum.total["7d"]).toEqual({ input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0 });
  });
});

describe("usageSince", () => {
  const row = (id: string, session: string | null, at: string, cost: number, runner = "rnr_1"): UsageRow => ({ id, run_id: "run_1", runner_id: runner, task_id: "tsk_1", session_id: session, at, input_tokens: cost * 10, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_micros: cost * 1_000_000 });

  it("counts a session's growth inside the window, never less than nothing, and a row without a session alone", () => {
    const rows = [row("a", "s", "2026-01-01T00:00:00Z", 1), row("b", "s", "2026-01-03T00:00:00Z", 3), row("c", "s", "2026-01-02T00:00:00Z", 2), row("d", null, "2026-01-03T00:00:00Z", 1), row("e", "t", "2026-01-01T00:00:00Z", 5)];
    const got = usageSince(rows, "2026-01-02T12:00:00Z").get("rnr_1")!;
    expect(got.cost_micros).toBe(1_000_000 + 1_000_000);
    expect(got.input_tokens).toBe(20);
    expect(usageSince(rows, "2026-01-04T00:00:00Z").size).toBe(0);
  });

  it("gives a session's spend to the runner of its latest row in the window", () => {
    const rows = [row("a", "s", "2026-01-02T00:00:00Z", 1, "rnr_1"), row("b", "s", "2026-01-03T00:00:00Z", 2, "rnr_2")];
    const got = usageSince(rows, "2026-01-01T00:00:00Z");
    expect(got.get("rnr_1")).toBeUndefined();
    expect(got.get("rnr_2")!.cost_micros).toBe(2_000_000);
  });
});
