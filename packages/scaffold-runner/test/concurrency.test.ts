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

  it("anything but parallel waits: a park or an invalid reply", async () => {
    const b = await withConcurrency(3);
    h.agents.decisions.push({ structured: { decision: "park", reason: "They contradict each other." } }, { structured: { decision: "maybe", reason: "?" } });
    await h.runner.poll();
    await b.building("WEB-1");
    expect(await h.runner.poll()).toBe(false);
    expect(h.runner.driving).toEqual(["WEB-1"]);
    expect((await runsOf("WEB-1"))[0]!.decisions.map((d) => `${d.decision} ${(d.payload as { case: string }).case}`)).toEqual(["park overlap:WEB-2", "park overlap:WEB-3"]);
    b.release("WEB-1");
    await h.runner.idle();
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
    expect(log).toEqual(["check", "pull start", "pull end", "pull rejected", "delete start", "delete end"]);
  });
});
