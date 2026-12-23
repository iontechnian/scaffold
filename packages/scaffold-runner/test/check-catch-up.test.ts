// RUN-27: the check stage brings a branch behind main up to date before it checks, pushes and waits
// for CI, since GitHub runs no CI on a PR that conflicts with its base: a clean merge by the runner,
// a conflict to the merge-conflict decision agent. A PR GitHub still calls conflicting when CI
// reports nothing is parked saying so. Real scaffold routes, fake GitHub, repo and agents.
import { afterEach, describe, expect, it } from "vitest";
import { FetchError } from "../src/repo/repo.js";
import { harness, stageLines, type Harness } from "./harness.js";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const runsOf = async (ref: string) => h.svc.services.runs.listForTask({ task: ref });

describe("the check stage with a branch behind main", () => {
  it("a clean merge: the runner merges main in before the checks and the push, in the same stage", async () => {
    h = await harness();
    h.repo.merges.push("merged");
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(h.repo.mainMerges[0]).toBe("WEB-1");
    expect(h.repo.checked).toEqual(["WEB-1"]);
    expect(h.agents.decisionRequests).toHaveLength(0);
  });

  it("a conflict: a merge-conflict decision resolves it, then the check pushes the merged branch and CI runs", async () => {
    h = await harness();
    h.repo.merges.push("conflict");
    h.repo.merge = { inProgress: true, unmerged: ["src/a.ts"], containsMain: false };
    h.agents.decisions.push({ structured: { decision: "resolve", reason: "Both sides added an import." } });
    h.agents.onDecision = () => void (h.repo.merge = { inProgress: false, unmerged: [], containsMain: true });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[2]!.summary).toBe("catch-up: resolved by a decision agent: Both sides added an import.");
    expect(run!.decisions.map((d) => d.point)).toEqual(["merge_conflict"]);
    // Asked again before the check, main is already in.
    expect(h.repo.mainMerges).toHaveLength(2);
    expect(h.repo.checked).toEqual(["WEB-1"]);
    expect(run!.pr).toBe("https://github.com/acme/web/pull/1");
  });

  it("a conflict the decision agent parks parks the run before anything is pushed", async () => {
    h = await harness();
    h.repo.merges.push("conflict");
    h.repo.merge = { inProgress: true, unmerged: ["src/a.ts"], containsMain: false };
    h.agents.decisions.push({ structured: { decision: "park", reason: "Main removed the login form." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "follow-up failed"]);
    expect(h.repo.checked).toEqual([]);
    expect(h.gh.prs.size).toBe(0);
    expect(h.repo.aborted).toBe(1);
  });

  it("a merge that errors fails the check stage, which parks the run", async () => {
    h = await harness();
    h.repo.mergeMain = async () => {
      throw new Error("git fetch failed");
    };
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(run!.stages.at(-1)).toMatchObject({ stage: "check", status: "failed", summary: "error: main couldn't be merged in: git fetch failed" });
    expect(h.repo.checked).toEqual([]);
  });

  it("uncommitted changes go to a checks follow-up before main is merged in, not to a park", async () => {
    h = await harness();
    h.repo.dirty = ["?? src/new.ts"];
    h.repo.merges.push("merged");
    const uncommitted = h.repo.uncommitted.bind(h.repo);
    // The follow-up's build agent commits them.
    h.repo.uncommitted = async () => {
      const d = await uncommitted();
      h.repo.dirty = [];
      return d;
    };
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check failed", "follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[2]!.summary).toBe("checks failed: the worktree has uncommitted changes; commit them");
    expect(h.agents.buildRequests[1]!.prompt).toContain("?? src/new.ts");
    // Merged only once the worktree was clean.
    expect(h.repo.mainMerges).toEqual(["WEB-1"]);
  });

  it("a failed fetch is retried at the next poll rather than parking the run", async () => {
    h = await harness();
    const mergeMain = h.repo.mergeMain.bind(h.repo);
    let failures = 1;
    h.repo.mergeMain = async (ref: string) => {
      if (failures-- > 0) throw new FetchError("git fetch failed: Could not resolve host: github.com");
      return mergeMain(ref);
    };
    await h.runner.tick();
    let [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("active");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded"]);
    await h.runner.tick();
    [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
  });

  it("no CI checks on a PR GitHub calls conflicting: the park says it conflicts", async () => {
    h = await harness();
    h.gh.waitForChecks = async () => {
      for (const pr of h.gh.prs.values()) pr.mergeable = "CONFLICTING";
      return { green: false, failing: [], summary: "no CI checks reported in 15 minutes" };
    };
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    const check = run!.stages.find((s) => s.stage === "check")!;
    expect(check.status).toBe("failed");
    expect(check.summary).toBe("CI didn't start: GitHub says https://github.com/acme/web/pull/1 conflicts with main, and it runs no CI on a conflicting PR (no CI checks reported in 15 minutes)");
  });

  it("no CI checks on a mergeable PR keeps the plain reason", async () => {
    h = await harness();
    h.gh.ci.push({ green: false, failing: [], summary: "no CI checks reported in 15 minutes" });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.stages.find((s) => s.stage === "check")!.summary).toBe("CI didn't finish: no CI checks reported in 15 minutes");
  });
});
