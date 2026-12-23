// RUN-12 (docs/suite/runner.md §7, decisions.md D85): budgets per run and per task, in USD, checked
// before each step that may start an agent; one reached parks the task with the numbers, and each
// agent is capped at what is left (the SDK's maxBudgetUsd). The fake agents cost $0.50 per new
// session (test/harness.ts).
import { afterEach, describe, expect, it } from "vitest";
import { readRunnerConfig } from "../src/config/runner-config.js";
import { BudgetAgents } from "../src/agents/budget-agents.js";
import { budgetReached, remainingUsd, type BudgetCheck } from "../src/run/budget.js";
import { FakeAgents, harness, stageLines, type Harness } from "./harness.js";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const FINDING = { structured: { findings: [{ title: "x", severity: "low", detail: "x" }] } };

describe("budgets, end to end", () => {
  it("a run past its budget per run is parked with the numbers, and its agents are capped at what was left", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 0.9;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.agents.reviews.push(FINDING);
    await h.runner.tick();
    const [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("parked");
    // Build ($0.50) and review ($0.50) ran; the follow-up for the finding didn't.
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review failed"]);
    expect(h.agents.buildRequests.map((r) => r.maxBudgetUsd)).toEqual([0.9]);
    expect(h.agents.reviewRequests[0]!.maxBudgetUsd).toBeCloseTo(0.4);
    const t = await h.svc.services.tasks.getTask({ task: "WEB-1" });
    expect(t.status_category).toBe("review");
    // A budget is raised, not answered (RUN-26).
    const q = t.comments.at(-1)!;
    expect(q.kind).toBe("progress");
    expect(q.body).not.toContain("Answer here");
    expect(q.body).toContain("budget per run reached");
    expect(q.body).toContain("has cost $1.00");
    expect(q.body).toContain("of its $0.90 budget per run");
    expect(q.body).toContain("tokens");
  });

  it("a task past its budget per task is parked again on its next attempt before any agent starts", async () => {
    h = await harness();
    h.deps.config.taskBudgetUsd = 1;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.agents.reviews.push(FINDING);
    await h.runner.tick();
    expect((await h.svc.services.runs.listForTask({ task: "WEB-1" }))[0]!.status).toBe("parked");
    const asked = h.agents.requests.length;

    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo", comment: "Carry on." });
    await h.runner.tick();
    const runs = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(runs.map((r) => r.status)).toEqual(["parked", "parked"]);
    expect(runs[1]!.stages).toEqual([]);
    expect(h.agents.requests.length).toBe(asked);
    const q = (await h.svc.services.tasks.getTask({ task: "WEB-1" })).comments.at(-1)!;
    expect(q.body).toContain("budget per task reached");
    expect(q.body).toContain("the task has cost $1.00");
    expect(q.body).toContain("over 2 runs of its $1.00 budget per task");
    expect(q.body).toContain("raise task_budget_usd");
  });

  it("a waiting run's changes-requested follow-up is capped at what is left, or parked instead when nothing is", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 1.5;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    expect((await h.svc.services.runs.listForTask({ task: "WEB-1" }))[0]!.status).toBe("waiting");
    // Build and review cost $1.00 of $1.50: the follow-up build resumes its session with $0.50 as its cap.
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo", comment: "Rename the button." });
    await h.runner.tick();
    expect(h.agents.buildRequests).toHaveLength(2);
    expect(h.agents.buildRequests[1]).toMatchObject({ resume: "ses-1", maxBudgetUsd: expect.closeTo(0.5) });
    // That took the run to $1.50: it parks before its review, and stays parked.
    const [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("parked");
    expect((await h.svc.services.tasks.getTask({ task: "WEB-1" })).comments.at(-1)!.body).toContain("budget per run reached");
  });

  it("a waiting run at its budget is parked when changes are requested, without starting an agent", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 1.5;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    h.deps.config.runBudgetUsd = 1;
    const asked = h.agents.requests.length;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo", comment: "Rename the button." });
    await h.runner.tick();
    const [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("parked");
    expect(stageLines(run!).slice(5)).toEqual([]);
    expect(h.agents.requests.length).toBe(asked);
    const t = await h.svc.services.tasks.getTask({ task: "WEB-1" });
    expect(t.status_category).toBe("review");
    expect(t.comments.at(-1)!.body).toContain("budget per run reached: this run (run 1 of WEB-1) has cost $1.00");
  });

  it("a park already due keeps its reason past a budget, with the numbers after it, and asks no decision agent", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 0.5;
    h.agents.builds.push({ structured: { status: "blocked", summary: "This is two tasks." } });
    await h.runner.tick();
    const [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("parked");
    expect(h.agents.decisionRequests).toEqual([]);
    const body = (await h.svc.services.tasks.getTask({ task: "WEB-1" })).comments.at(-1)!.body;
    expect(body).toMatch(/: build failed: the build agent answered blocked; also budget per run reached: this run \(run 1 of WEB-1\) has cost \$0\.50/);
    // The build agent's answer once, under the heading (RUN-29).
    expect(body.split("This is two tasks.")).toHaveLength(2);
  });

  it("the oversized-task decision agent is capped at what is left", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 2;
    h.agents.builds.push({ structured: { status: "blocked", summary: "This is two tasks." } });
    await h.runner.tick();
    expect(h.agents.decisionRequests.map((r) => r.maxBudgetUsd)).toEqual([expect.closeTo(1.5)]);
  });

  it("without budgets nothing is capped", async () => {
    h = await harness({ merges: true });
    await h.runner.tick();
    expect(h.agents.requests.every((r) => r.maxBudgetUsd === undefined)).toBe(true);
  });

  it("the runner reports its budgets when it registers", async () => {
    h = await harness();
    h.deps.config.runBudgetUsd = 5;
    h.deps.config.taskBudgetUsd = 12.5;
    await h.runner.register();
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ run_budget_usd: 5, task_budget_usd: 12.5 });
    h.deps.config.runBudgetUsd = null;
    await h.runner.register();
    expect(await h.svc.services.runners.get("sandbox-1")).toMatchObject({ run_budget_usd: null, task_budget_usd: 12.5 });
  });
});

describe("budget units", () => {
  const check = (run: number, task: number, budgets: { run?: number; task?: number }): BudgetCheck => {
    const u = (cost: number) => ({ input_tokens: 10, output_tokens: 10, cache_read_tokens: 1000, cache_write_tokens: 0, cost_usd: cost });
    return { run: { usage: u(run), budget: budgets.run ?? null }, task: { usage: u(task), runs: 2, budget: budgets.task ?? null } };
  };

  it("what is left is the nearer budget's room", () => {
    expect(remainingUsd(check(1, 3, { run: 2, task: 3.5 }))).toBe(0.5);
    expect(remainingUsd(check(1, 3, { run: 2 }))).toBe(1);
    expect(remainingUsd(check(1, 3, {}))).toBeNull();
  });

  it("a budget is reached at its amount, or when an agent stopped at its cap", () => {
    expect(budgetReached(check(1, 3, { run: 2, task: 4 }), "run 2 of WEB-1")).toBeNull();
    expect(budgetReached(check(2, 3, { run: 2 }), "run 2 of WEB-1")).toMatch(/^budget per run reached: this run \(run 2 of WEB-1\) has cost \$2\.00 \(1\.0k tokens\) of its \$2\.00 budget per run; the task has cost \$3\.00 \(1\.0k tokens\) over 2 runs of its unlimited budget per task\. Moving the task back/);
    expect(budgetReached(check(1.99, 3, { run: 2, task: 4 }), "r", true)).toMatch(/^an agent stopped at what was left of the budget: .*Moving the task back/);
    expect(budgetReached(check(1, 3.99, { run: 2, task: 4 }), "r", true)).toMatch(/raise task_budget_usd/);
  });

  it("BudgetAgents caps each query at what is left and takes off what it spent", async () => {
    const inner = new FakeAgents();
    const a = new BudgetAgents(inner, 1.2);
    await a.run({ prompt: "Build it", model: "opus" });
    expect(a.remaining).toBeCloseTo(0.7);
    // A resumed query: only what it spent beyond the session's earlier cost counts, and its cap is
    // only what is left (the SDK's maxBudgetUsd counts a query's own spend, not its session's).
    await a.run({ prompt: "Fix it", model: "opus", resume: "ses-1", priorUsage: { total_cost_usd: 0.5 } });
    expect(a.remaining).toBeCloseTo(0.2);
    expect(inner.requests.map((r) => r.maxBudgetUsd)).toEqual([1.2, expect.closeTo(0.7)]);
  });
});

describe("budget settings", () => {
  const env = { SCAFFOLD_RUNNER_URL: "http://x", SCAFFOLD_RUNNER_TOKEN: "t" };

  it("are read in USD; unset or none is no budget, and none still keeps a definition's budget off", () => {
    expect(readRunnerConfig({ ...env })).toMatchObject({ runBudgetUsd: null, taskBudgetUsd: null });
    const c = readRunnerConfig({ ...env, SCAFFOLD_RUNNER_RUN_BUDGET_USD: "2.5", SCAFFOLD_RUNNER_TASK_BUDGET_USD: "none" });
    expect(c).toMatchObject({ runBudgetUsd: 2.5, taskBudgetUsd: null });
    expect([...c.setByEnv].sort()).toEqual(["run_budget_usd", "task_budget_usd"]);
    expect(() => readRunnerConfig({ ...env, SCAFFOLD_RUNNER_RUN_BUDGET_USD: "0" })).toThrow(/SCAFFOLD_RUNNER_RUN_BUDGET_USD is "0"; use an amount in USD/);
    expect(() => readRunnerConfig({ ...env, SCAFFOLD_RUNNER_TASK_BUDGET_USD: "lots" })).toThrow(/SCAFFOLD_RUNNER_TASK_BUDGET_USD/);
    expect(() => readRunnerConfig({ ...env, SCAFFOLD_RUNNER_TASK_BUDGET_USD: "2500" })).toThrow(/up to 2000/);
  });
});
