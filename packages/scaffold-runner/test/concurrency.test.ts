// RUN-19 (decisions.md D76 (1), D82 (4)): the runner builds up to `concurrency` tasks at once; a
// task starts beside one being built only when the overlapping-tasks decision says parallel
// (recorded on the run being built, reused at later polls), a `runs-alone` task runs alone, one
// task moved by a person stops only its own agent; and the parts that make that safe: per-run
// agents (`ScopedAgents`) and main-checkout commands one at a time (`SerialRepo`).
import { afterEach, describe, expect, it } from "vitest";
import type { AgentRequest, AgentResult, Agents } from "../src/agents/agents.js";
import { ScopedAgents } from "../src/agents/scoped-agents.js";
import { RUNS_ALONE_TAG } from "../src/run/overlap-gate.js";
import { SerialRepo } from "../src/repo/serial-repo.js";
import type { Repo } from "../src/repo/repo.js";
import { DECISION_PROMPT_START } from "../src/decisions/decide.js";
import { harness, stageLines, type Harness } from "./harness.js";

let h: Harness;
afterEach(async () => {
  await h?.close();
  // The unit tests below have no harness: don't close this one twice.
  h = undefined as unknown as Harness;
});

const runsOf = async (ref: string) => h.svc.services.runs.listForTask({ task: ref });
const task = (ref: string) => h.svc.services.tasks.getTask({ task: ref });

/**
 * Holds every build agent until its task is let go (or its run's agent is aborted), so tests can
 * see several runs at once. Review and decision agents answer at once.
 */
function holdBuilds(hh: Harness) {
  const waiting = new Map<string, () => void>();
  const started: string[] = [];
  const answer = hh.agents.run.bind(hh.agents);
  hh.agents.run = async (req: AgentRequest): Promise<AgentResult> => {
    const ref = /\.worktrees\/([A-Z]+-\d+)/.exec(req.prompt)?.[1];
    if (!ref || req.prompt.startsWith("Review ") || req.prompt.startsWith(DECISION_PROMPT_START)) return answer(req);
    started.push(ref);
    const aborted = await new Promise<boolean>((resolve) => {
      waiting.set(ref, () => resolve(false));
      req.signal?.addEventListener("abort", () => resolve(true), { once: true });
    });
    waiting.delete(ref);
    if (aborted) return { sessionId: `ses-${ref}`, model: null, ok: false, aborted: true, error: "aborted", text: "", structured: null, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, total_cost_usd: 0 } };
    return answer(req);
  };
  const until = async (pred: () => boolean) => {
    for (let i = 0; i < 200 && !pred(); i++) await new Promise((r) => setTimeout(r, 5));
    expect(pred()).toBe(true);
  };
  return {
    started,
    /** Waits until the build agent of `ref` is held. */
    building: (ref: string) => until(() => waiting.has(ref)),
    release: (ref: string) => waiting.get(ref)!(),
  };
}

const withConcurrency = async (n: number) => {
  h = await harness();
  h.deps.config.concurrency = n;
  if (process.env.DEBUG_RUNNER) h.deps.log = { info: (m: string) => console.log(m), error: (m: string) => console.log("ERR", m) } as never;
  await h.svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Profile" }] });
  return holdBuilds(h);
};

describe("several tasks at once", () => {
  it("parallel: runs up to N tasks at once, each to its own hand-off", async () => {
    const b = await withConcurrency(2);
    h.agents.decisions.push({ structured: { decision: "parallel", reason: "Different files." } });
    // One poll fills both places: WEB-2 is asked about against WEB-1, claimed just before it.
    expect(await h.runner.poll()).toBe(true);
    await b.building("WEB-1");
    await b.building("WEB-2");
    // Both are built at once; the third waits for a place, without a decision.
    expect(h.runner.driving.sort()).toEqual(["WEB-1", "WEB-2"]);
    expect(await h.runner.poll()).toBe(false);
    expect(h.agents.decisionRequests).toHaveLength(1);
    expect(await runsOf("WEB-3")).toEqual([]);

    // The decision is recorded on the run of the task being built, with both sides.
    const [first] = await runsOf("WEB-1");
    expect(first!.decisions.map((d) => `${d.point} ${d.decision}`)).toEqual(["overlapping_tasks parallel"]);
    const prompt = h.agents.decisionRequests[0]!.prompt;
    expect(prompt).toContain('### Being built: WEB-1 ("Login")');
    expect(prompt).toContain('### Next: WEB-2 ("Signup")');
    // WEB-1's worktree may or may not have its changes yet: the description's doc is there either way.
    expect(prompt).toMatch(/### Being built[^#]*Files it touched before: [^\n]*docs\/suite\/runner\.md/);

    b.release("WEB-2");
    b.release("WEB-1");
    await h.runner.idle();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("waiting");
    expect((await runsOf("WEB-2"))[0]!.status).toBe("waiting");
  });

  it("the overlapping-tasks decision is capped by the budgets of the run it is recorded on (RUN-12)", async () => {
    const b = await withConcurrency(2);
    h.deps.config.runBudgetUsd = 5;
    h.agents.decisions.push({ structured: { decision: "parallel", reason: "Different files." } });
    expect(await h.runner.poll()).toBe(true);
    await b.building("WEB-1");
    await b.building("WEB-2");
    // WEB-1's run has spent nothing yet (its build is held): the decision may spend all of its $5.
    expect(h.agents.decisionRequests.map((r) => r.maxBudgetUsd)).toEqual([5]);
    b.release("WEB-1");
    b.release("WEB-2");
    await h.runner.idle();
  });

  it("three at once when the setting allows it and every decision says parallel", async () => {
    const b = await withConcurrency(3);
    h.agents.decisions.push(...Array.from({ length: 3 }, () => ({ structured: { decision: "parallel", reason: "Apart." } })));
    expect(await h.runner.poll()).toBe(true);
    for (const ref of ["WEB-1", "WEB-2", "WEB-3"]) await b.building(ref);
    expect(h.runner.driving.sort()).toEqual(["WEB-1", "WEB-2", "WEB-3"]);
    // WEB-3 was asked about against both tasks being built: one decision on each run.
    expect((await runsOf("WEB-1"))[0]!.decisions).toHaveLength(2);
    expect((await runsOf("WEB-2"))[0]!.decisions.map((d) => d.decision)).toEqual(["parallel"]);
    for (const ref of ["WEB-1", "WEB-2", "WEB-3"]) b.release(ref);
    await h.runner.idle();
    for (const ref of ["WEB-1", "WEB-2", "WEB-3"]) expect((await runsOf(ref))[0]!.status).toBe("waiting");
  });

  it("serialize: the second task waits, without asking again, until the first is handed off", async () => {
    const b = await withConcurrency(2);
    await h.svc.services.taskWrites.updateTask({ task: "WEB-3", status: "backlog" });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.agents.decisions.push({ structured: { decision: "serialize", reason: "Both change the auth form." } });
    expect(await h.runner.poll()).toBe(true);
    await b.building("WEB-1");
    // Released while WEB-1 is built: the case has what WEB-1's branch changes so far.
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "todo" });
    expect(await h.runner.poll()).toBe(false);
    expect(h.agents.decisionRequests[0]!.prompt).toContain("Files it touched before: src/login.ts, docs/suite/runner.md");
    expect(await h.runner.poll()).toBe(false);
    // Asked once: the recorded decision holds until WEB-1 is handed off.
    expect(h.agents.decisionRequests).toHaveLength(1);
    expect(await runsOf("WEB-2")).toEqual([]);
    expect((await task("WEB-2")).status_category).toBe("todo");
    expect((await runsOf("WEB-1"))[0]!.decisions.map((d) => `${d.decision}: ${d.reason}`)).toEqual(["serialize: Both change the auth form."]);

    b.release("WEB-1");
    await h.runner.idle();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("waiting");
    // WEB-1 is handed off (a waiting PR doesn't count): WEB-2 starts without a decision.
    expect(await h.runner.poll()).toBe(true);
    await b.building("WEB-2");
    b.release("WEB-2");
    await h.runner.idle();
    expect((await runsOf("WEB-2"))[0]!.status).toBe("waiting");
    expect(h.agents.decisionRequests).toHaveLength(1);
  });

  it("anything but parallel waits: a park, or an invalid reply, which is asked again; one task asked about per poll", async () => {
    const b = await withConcurrency(3);
    h.agents.decisions.push({ structured: { decision: "park", reason: "They contradict each other." } }, { structured: { decision: "maybe", reason: "?" } });
    // The first poll claims WEB-1 and asks about WEB-2 (park), then stops looking.
    await h.runner.poll();
    await b.building("WEB-1");
    expect(h.agents.decisionRequests).toHaveLength(1);
    // The next reuses WEB-2's park and asks about WEB-3 (an invalid reply).
    expect(await h.runner.poll()).toBe(false);
    // The next asks about WEB-3 again (no canned reply: park); WEB-2's park still holds.
    expect(await h.runner.poll()).toBe(false);
    expect(h.runner.driving).toEqual(["WEB-1"]);
    const decisions = (await runsOf("WEB-1"))[0]!.decisions;
    expect(decisions.map((d) => `${d.decision} ${(d.payload as { case: string }).case}${"invalid_reply" in (d.payload as object) ? " (invalid)" : ""}`)).toEqual([
      "park overlap:WEB-2",
      "park overlap:WEB-3 (invalid)",
      "park overlap:WEB-3",
    ]);
    b.release("WEB-1");
    await h.runner.idle();
  });

  it("waiting runs are polled while every place is taken; their work waits for a place", async () => {
    const b = await withConcurrency(1);
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-3", status: "backlog" });
    await h.runner.poll();
    await b.building("WEB-1");
    b.release("WEB-1");
    await h.runner.idle();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("waiting");

    // WEB-2 takes the only place; main moves on for WEB-1's PR, and then the person merges it.
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "todo" });
    await h.runner.poll();
    await b.building("WEB-2");
    h.repo.behind.add("WEB-1-the-task");
    expect(await h.runner.poll()).toBe(false);
    expect(h.runner.driving).toEqual(["WEB-2"]);
    expect(stageLines((await runsOf("WEB-1"))[0]!)).toHaveLength(5);
    h.gh.prs.get((await runsOf("WEB-1"))[0]!.pr!)!.state = "MERGED";
    await h.runner.poll();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("merged");
    expect((await task("WEB-1")).status_category).toBe("done");
    b.release("WEB-2");
    await h.runner.idle();
  });

  it("a waiting run's work that fails before the run is active again is only logged and tried again later, never parked", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    h.repo.behind.add("WEB-1-the-task");
    h.repo.mergeMain = async () => {
      throw new Error("git fetch failed");
    };
    for (let i = 0; i < 4; i++) expect(await h.runner.tick()).toBe(false);
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toHaveLength(5);
  });

  it("a run whose drive failed isn't driven again before a poll interval has passed", async () => {
    h = await harness();
    h.deps.config.pollSeconds = 60;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    const startStage = h.deps.api.startStage.bind(h.deps.api);
    let tries = 0;
    h.deps.api.startStage = async () => {
      tries++;
      throw new Error("refused");
    };
    expect(await h.runner.tick()).toBe(false);
    expect(await h.runner.tick()).toBe(false);
    expect(tries).toBe(1);
    h.deps.api.startStage = startStage;
    expect((await h.deps.api.getRun(opened.id)).status).toBe("active");
  });

  it("a run waiting out a retry keeps its place: with concurrency 1 no other task is claimed beside it", async () => {
    h = await harness();
    h.deps.config.pollSeconds = 60;
    await h.deps.api.claimTask("WEB-1", 60);
    await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    h.deps.api.startStage = async () => {
      throw new Error("refused");
    };
    expect(await h.runner.tick()).toBe(false);
    expect(await h.runner.tick()).toBe(false);
    expect(await runsOf("WEB-2")).toEqual([]);
    expect((await task("WEB-2")).status_category).toBe("todo");
  });

  it("above 1, a task beside a run waiting out a retry goes through the overlapping-tasks decision", async () => {
    h = await harness();
    h.deps.config.concurrency = 2;
    h.deps.config.pollSeconds = 60;
    await h.deps.api.claimTask("WEB-1", 60);
    await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    const startStage = h.deps.api.startStage.bind(h.deps.api);
    h.deps.api.startStage = async () => {
      throw new Error("refused");
    };
    expect(await h.runner.tick()).toBe(false);
    h.deps.api.startStage = startStage;
    // No decision queued: the decision agent parks, so WEB-2 waits.
    expect(await h.runner.tick()).toBe(false);
    expect(h.agents.decisionRequests).toHaveLength(1);
    expect(h.agents.decisionRequests[0]!.prompt).toContain('### Being built: WEB-1 ("Login")');
    expect(await runsOf("WEB-2")).toEqual([]);
  });

  it("a waiting run's work that changes nothing (the task can't be claimed) isn't launched again before a poll interval", async () => {
    h = await harness();
    h.deps.config.pollSeconds = 60;
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo", comment: "Please rename the button." });
    let claims = 0;
    h.deps.api.claimTask = async () => {
      claims++;
      return { claimed: false } as never;
    };
    expect(await h.runner.poll()).toBe(true);
    await h.runner.idle();
    // The loop would poll again at once: the same work isn't launched, so it rests.
    expect(await h.runner.poll()).toBe(false);
    expect(claims).toBe(1);
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
  });

  it(`a task tagged ${RUNS_ALONE_TAG} runs alone, without a decision`, async () => {
    const b = await withConcurrency(3);
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", tags: [RUNS_ALONE_TAG] });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-3", tags: [RUNS_ALONE_TAG] });
    await h.runner.poll();
    await b.building("WEB-1");
    expect(await h.runner.poll()).toBe(false);
    expect(h.runner.driving).toEqual(["WEB-1"]);
    b.release("WEB-1");
    await h.runner.idle();

    // WEB-2 starts; WEB-3, which runs alone, waits for it.
    expect(await h.runner.poll()).toBe(true);
    await b.building("WEB-2");
    expect(await h.runner.poll()).toBe(false);
    expect(h.runner.driving).toEqual(["WEB-2"]);
    expect(h.agents.decisionRequests).toHaveLength(0);
    b.release("WEB-2");
    await h.runner.idle();
  });

  it("a task moved by a person stops only its own run's agent", async () => {
    const b = await withConcurrency(2);
    h.agents.decisions.push({ structured: { decision: "parallel", reason: "Apart." } });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-3", status: "backlog" });
    await h.runner.poll();
    await b.building("WEB-1");
    await b.building("WEB-2");
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "cancelled" });
    await h.runner.renewLeases();
    // WEB-1's run ends; WEB-2's agent is still building.
    for (let i = 0; i < 200 && h.runner.driving.length > 1; i++) await new Promise((r) => setTimeout(r, 5));
    const [first] = await runsOf("WEB-1");
    expect(first!.status).toBe("closed");
    expect(stageLines(first!)).toEqual(["prepare succeeded", "build skipped"]);
    expect(h.runner.driving).toEqual(["WEB-2"]);
    b.release("WEB-2");
    await h.runner.idle();
    expect((await runsOf("WEB-2"))[0]!.status).toBe("waiting");
  });

  it("with concurrency 1 a second task isn't considered while one is built", async () => {
    const b = await withConcurrency(1);
    await h.runner.poll();
    await b.building("WEB-1");
    expect(await h.runner.poll()).toBe(false);
    expect(h.agents.decisionRequests).toHaveLength(0);
    b.release("WEB-1");
    await h.runner.idle();
  });
});

describe("ScopedAgents", () => {
  it("abort stops this scope's agents only, and later agents run", async () => {
    const signals: AbortSignal[] = [];
    const inner: Agents = {
      run: async (req) => {
        signals.push(req.signal!);
        return {} as AgentResult;
      },
      abort: () => {},
      sessionUsage: async () => null,
    };
    const a = new ScopedAgents(inner);
    const other = new ScopedAgents(inner);
    await a.run({ prompt: "x", model: "m" });
    await other.run({ prompt: "x", model: "m" });
    a.abort();
    await a.run({ prompt: "x", model: "m" });
    expect(signals.map((s) => s.aborted)).toEqual([true, false, false]);
  });
});

describe("SerialRepo", () => {
  it("runs main-checkout commands one at a time, a failed one not blocking the next; worktree commands as they come", async () => {
    const log: string[] = [];
    const slow = (name: string, fail = false) => async () => {
      log.push(`${name} start`);
      await new Promise((r) => setTimeout(r, 10));
      log.push(`${name} end`);
      if (fail) throw new Error(`${name} failed`);
    };
    const inner = {
      root: "/repo",
      pullMain: slow("pull", true),
      deleteBranch: slow("delete"),
      check: async () => (log.push("check"), { code: 0, output: "" }),
    } as unknown as Repo;
    const repo = new SerialRepo(inner);
    const all = [repo.pullMain().catch(() => log.push("pull rejected")), repo.deleteBranch("b"), repo.check("WEB-1")];
    await Promise.all(all);
    expect(log).toEqual(["pull start", "check", "pull end", "pull rejected", "delete start", "delete end"]);
  });

  it("runs the full checks one at a time, in their own queue beside the git commands (D91)", async () => {
    const log: string[] = [];
    const slow = (name: string, ms: number, fail = false) => async () => {
      log.push(`${name} start`);
      await new Promise((r) => setTimeout(r, ms));
      log.push(`${name} end`);
      if (fail) throw new Error(`${name} failed`);
      return { code: 0, output: "" };
    };
    const checks: Record<string, () => Promise<unknown>> = { "WEB-1": slow("check WEB-1", 10, true), "WEB-2": slow("check WEB-2", 10) };
    const inner = { root: "/repo", pullMain: slow("pull", 30), check: (ref: string) => checks[ref]!() } as unknown as Repo;
    const repo = new SerialRepo(inner);
    await Promise.all([repo.pullMain(), repo.check("WEB-1").catch(() => log.push("check WEB-1 rejected")), repo.check("WEB-2")]);
    // The second check waits for the first (even a failed one), not for the pull.
    expect(log).toEqual(["pull start", "check WEB-1 start", "check WEB-1 end", "check WEB-1 rejected", "check WEB-2 start", "check WEB-2 end", "pull end"]);
  });

  it("start sets up the worktree in turn (--no-build), then installs and builds beside the others", async () => {
    const log: string[] = [];
    const inner = {
      start: async (ref: string, _mode: unknown, opts: { build?: boolean }) => {
        log.push(`start ${ref} build=${opts.build}`);
        await new Promise((r) => setTimeout(r, 5));
        return { code: 0, output: "ok    ready" };
      },
      install: async (ref: string) => {
        log.push(`install ${ref}`);
        await new Promise((r) => setTimeout(r, 20));
        log.push(`installed ${ref}`);
        return { code: 0, output: "ok    build" };
      },
      deleteBranch: async () => void log.push("delete"),
    } as unknown as Repo;
    const repo = new SerialRepo(inner);
    const [started] = await Promise.all([repo.start("WEB-1", { title: "x" }), (async () => {
      await new Promise((r) => setTimeout(r, 1));
      await repo.deleteBranch("b");
    })()]);
    expect(started).toEqual({ code: 0, output: "ok    ready\nok    build" });
    // The branch deletion waited for the worktree's set-up, not for its install.
    expect(log).toEqual(["start WEB-1 build=false", "install WEB-1", "delete", "installed WEB-1"]);
  });
});
