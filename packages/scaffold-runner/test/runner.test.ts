// RUN-5 (docs/suite/runner.md §5, decisions.md D75, D76): the runner takes a released task through
// prepare, build, check, review, follow-ups and hand-off, in both merge modes; keeps a waiting PR
// up to date and closes its run when the person merges or closes it; parks at the retry limit or
// when the build is blocked (after a decision agent, test/decisions.test.ts); and carries on after a restart. Real scaffold routes, fake GitHub,
// repo and agents (test/harness.ts).
import { afterEach, describe, expect, it } from "vitest";
import { ScaffoldApiError } from "../src/scaffold/scaffold-api.js";
import { harness, stageLines, type Harness } from "./harness.js";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const runsOf = async (ref: string) => h.svc.services.runs.listForTask({ task: ref });
const task = (ref: string) => h.svc.services.tasks.getTask({ task: ref });
const lastComment = async (ref: string) => (await task(ref)).comments.at(-1)!;

describe("a released task, end to end", () => {
  it("with runner_merges_prs on: builds, checks, reviews, merges and closes the task", async () => {
    h = await harness({ merges: true });
    expect(await h.runner.tick()).toBe(true);

    const [run] = await runsOf("WEB-1");
    expect(run).toMatchObject({ status: "merged", attempt: 1, pr: "https://github.com/acme/web/pull/1", build_session_id: "ses-1" });
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[1]!.summary).toBe("briefing: yes; Built it.");
    expect(run!.usage.input_tokens).toBe(200);
    expect(h.gh.merged).toEqual(["https://github.com/acme/web/pull/1"]);
    expect(h.gh.comments.map((c) => c.body)).toEqual(["**Runner review** (medium, run 1 of WEB-1): no findings."]);
    const t = await task("WEB-1");
    expect(t.status_category).toBe("done");
    expect(t.lease_owner).toBeNull();
    expect((await lastComment("WEB-1")).kind).toBe("result");
    expect(h.repo.deleted).toEqual(["WEB-1-the-task"]);
    expect(h.repo.worktrees.size).toBe(0);

    // The build prompt names the worktree, the docs the task names, and carries the briefing.
    const prompt = h.agents.buildRequests[0]!.prompt;
    expect(prompt).toContain("/repo/.worktrees/WEB-1");
    expect(prompt).toContain("docs/suite/runner.md, D72");
    expect(prompt).toContain("WEB-1");
    expect(h.agents.reviewRequests[0]).toMatchObject({ effort: "medium" });
  });

  it("with it off: hands the PR to the person, waits, brings it up to date, and closes the run when the person merges", async () => {
    h = await harness();
    await h.runner.tick();
    let [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(h.gh.merged).toEqual([]);
    let t = await task("WEB-1");
    expect(t.status_category).toBe("review");
    expect(t.lease_owner).toBeNull();
    expect((await lastComment("WEB-1")).body).toContain("Ready for review");

    // The next poll takes WEB-2 (a waiting run doesn't count against concurrency).
    expect(await h.runner.tick()).toBe(true);
    expect((await runsOf("WEB-2"))[0]!.status).toBe("waiting");

    // main moves on: a clean merge, checks and CI again, no new review, handed back.
    h.repo.behind.add("WEB-1-the-task");
    h.repo.merges.push("merged");
    expect(await h.runner.tick()).toBe(true);
    h.repo.behind.clear();
    [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!).slice(5)).toEqual(["follow-up succeeded", "check succeeded", "hand-off succeeded"]);
    expect(run!.stages[5]!.summary).toBe("catch-up (clean): merged main without conflicts");
    expect(h.agents.reviewRequests).toHaveLength(2);

    // The person merges: the run closes and the task is done.
    h.gh.prs.get(run!.pr!)!.state = "MERGED";
    expect(await h.runner.tick()).toBe(false);
    [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    t = await task("WEB-1");
    expect(t.status_category).toBe("done");
  });

  it("a PR GitHub still calls conflicting after its branch contains main stays waiting", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    h.gh.prs.get("https://github.com/acme/web/pull/1")!.mergeable = "CONFLICTING";
    for (let i = 0; i < 3; i++) expect(await h.runner.tick()).toBe(false);
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toHaveLength(5);
    expect(h.agents.buildRequests).toHaveLength(1);
  });

  it("a PR closed unmerged closes the run; a task moved back to To Do gets a follow-up build on its PR", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo", comment: "Please rename the button." });
    await h.runner.tick();
    let [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!).slice(5)).toEqual(["follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[5]!.summary).toMatch(/^changes requested: /);
    expect(h.agents.buildRequests[1]!.prompt).toContain("moved the task back to To Do");
    expect((await task("WEB-1")).status_category).toBe("review");

    h.gh.prs.get(run!.pr!)!.state = "CLOSED";
    await h.runner.tick();
    [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("closed");
    expect((await lastComment("WEB-1")).body).toContain("closed without merging");
    expect((await lastComment("WEB-1")).body).toContain("create a new task");
  });
});

describe("follow-ups and parking", () => {
  it("findings go back to the same build session, then a low re-review of the new commits", async () => {
    h = await harness({ merges: true });
    h.agents.reviews.push({ structured: { findings: [{ title: "Missing hint", severity: "high", file: "src/a.ts", line: 3, detail: "Add a hint." }] } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review failed", "follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[3]!.summary).toBe("1 finding (medium): Missing hint");
    expect(h.gh.comments[0]!.body).toContain("**Missing hint** (high, `src/a.ts:3`)");
    const followUp = h.agents.buildRequests[1]!;
    expect(followUp.resume).toBe("ses-1");
    expect(followUp.prompt).toContain('"title": "Missing hint"');
    // A resumed session's tokens add to the build's (the spike's finding).
    expect(followUp.priorUsage).toMatchObject({ input_tokens: 100, total_cost_usd: 0.5 });
    expect(run!.stages[4]!.usage.input_tokens).toBe(200);
    expect(h.agents.reviewRequests[1]).toMatchObject({ effort: "low" });
    expect(h.agents.reviewRequests[1]!.prompt).toContain("--first-parent --no-merges sha2..HEAD");
  });

  it("each round runs the full check once, in the check stage; the agents are told to run only the quick one (D91)", async () => {
    h = await harness({ merges: true });
    h.agents.reviews.push({ structured: { findings: [{ title: "Missing hint", severity: "high", file: "src/a.ts", line: 3, detail: "Add a hint." }] } });
    h.repo.checks.push({ code: 1, output: "ok    build\nFAIL  test postgres in runner-core" });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    // Build, then a failed check; follow-up, check; review findings; follow-up, check: one full check per round.
    const lines = stageLines(run!);
    expect(lines.filter((l) => l.startsWith("check "))).toHaveLength(3);
    expect(h.repo.checked).toEqual(["WEB-1", "WEB-1", "WEB-1"]);
    const prompts = h.agents.buildRequests.map((r) => r.prompt);
    expect(prompts).toHaveLength(3);
    for (const p of prompts) {
      expect(p).toContain("node scripts/task/check.mjs --quick");
      expect(p).toContain("the runner runs the full check");
      expect(p).not.toMatch(/run node scripts\/task\/check\.mjs from/);
    }
    expect(prompts[1]).toContain("The runner's full check (node scripts/task/check.mjs) failed");
    // Tests run on the sandbox's Postgres (D86), taking turns under the test-run lock (D92), so the agent needs no URL of its own.
    for (const p of prompts) expect(p).not.toMatch(/SCAFFOLD_TEST_DATABASE_URL=/);
    expect(prompts[1]).toContain("it waits its turn on the sandbox's Postgres");
    expect(prompts[0]).toContain("take turns with every other test run on the sandbox's Postgres");
  });

  it("failing checks and red CI go to follow-ups; past the retry limit the task is parked with a question", async () => {
    h = await harness({ merges: true });
    h.repo.checks.push({ code: 1, output: "ok    build\nFAIL  tests (2 failed)" });
    h.gh.ci.push({ green: false, failing: ["test"], summary: "CI red: test" }, { green: false, failing: ["test"], summary: "CI red: test" });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check failed", "follow-up succeeded", "check failed", "follow-up succeeded", "check failed"]);
    expect(run!.stages[2]!.summary).toBe("checks failed: tests (2 failed)");
    expect(h.agents.buildRequests[1]!.prompt).toContain("FAIL  tests (2 failed)");
    expect(h.agents.buildRequests[2]!.prompt).toContain("CI is red");
    const t = await task("WEB-1");
    expect(t.status_category).toBe("review");
    expect(t.lease_owner).toBeNull();
    const q = await lastComment("WEB-1");
    expect(q.kind).toBe("question");
    expect(q.body).toContain("retry limit reached");
    expect(h.gh.merged).toEqual([]);
  });

  it("a build agent that says the task is blocked parks it with its reason, once a decision agent parks it too", async () => {
    h = await harness();
    h.agents.builds.push({ structured: { status: "blocked", summary: "The task doesn't say which form." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(run!.decisions.map((d) => `${d.point} ${d.decision}`)).toEqual(["oversized_task park"]);
    expect((await lastComment("WEB-1")).body).toContain("The task doesn't say which form.");
  });

  it("a build agent that answers already_done: one short comment, the task in review, no decision agent, check or review, the run closed (RUN-29)", async () => {
    h = await harness({ merges: true });
    h.repo.diffText = "";
    h.agents.builds.push({ structured: { status: "already_done", summary: "Its subtasks WEB-3 and WEB-4 are merged, and main signs in as Done when says." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run).toMatchObject({ status: "closed", pr: null });
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded"]);
    expect(run!.stages[1]!.summary).toBe("briefing: yes; already done: Its subtasks WEB-3 and WEB-4 are merged, and main signs in as Done when says.");
    expect(h.agents.decisionRequests).toEqual([]);
    expect(h.agents.reviewRequests).toEqual([]);
    expect(h.repo.checked).toEqual([]);
    expect(h.gh.merged).toEqual([]);
    const t = await task("WEB-1");
    expect(t.status_category).toBe("review");
    expect(t.lease_owner).toBeNull();
    const runnerComments = t.comments.filter((c) => c.body.includes("WEB-1**"));
    expect(runnerComments).toHaveLength(1);
    expect(runnerComments[0]).toMatchObject({ kind: "result" });
    expect(runnerComments[0]!.body).toBe(
      "**Nothing to build for WEB-1** (run 1 of WEB-1): Its subtasks WEB-3 and WEB-4 are merged, and main signs in as Done when says.\n\nMove it to Done if you agree, or back to To Do to have the runner try again.",
    );
    expect(h.repo.worktrees.has("WEB-1")).toBe(false);
  });

  it("an already_done answer over work that isn't on main is built as done, so the work isn't dropped (RUN-29)", async () => {
    h = await harness({ merges: true });
    // The branch has commits off main (an earlier attempt's, or the agent's own before a restart).
    h.agents.builds.push({ structured: { status: "already_done", summary: "Done when is met." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect((await task("WEB-1")).comments.some((c) => c.body.includes("Nothing to build"))).toBe(false);
  });

  it("an already_done build whose move to review the evidence gate refuses parks with a question instead of closing (RUN-29)", async () => {
    h = await harness();
    await h.svc.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    h.repo.diffText = "";
    h.agents.builds.push({ structured: { status: "already_done", summary: "Merged by WEB-3." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    const c = await lastComment("WEB-1");
    expect(c.kind).toBe("question");
    expect(c.body).toContain("nothing to build, but the task couldn't move to review");
    expect(c.body).toContain("The build agent found nothing to build: Merged by WEB-3.");
    expect((await task("WEB-1")).comments.some((x) => x.body.includes("**Nothing to build"))).toBe(false);
  });

  it("a space that requires evidence keeps the runner from merging without it", async () => {
    h = await harness({ merges: true });
    await h.svc.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(h.gh.merged).toEqual([]);
    expect((await lastComment("WEB-1")).body).toContain("requires evidence");
  });
});

describe("restarts", () => {
  it("a stage left running is marked skipped and the build session is resumed", async () => {
    h = await harness({ merges: true });
    // A runner that died mid-build: the run and its stages as it left them.
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    await h.deps.api.startStage(opened.id, { stage: "prepare", status: "succeeded" });
    await h.deps.api.updateRun(opened.id, { build_session_id: "ses-old" });
    await h.deps.api.startStage(opened.id, { stage: "build", session_id: "ses-old" });
    h.repo.worktrees.add("WEB-1");

    const fresh = h.restart();
    await fresh.register();
    expect(await fresh.tick()).toBe(true);
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build skipped", "build succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[1]!.summary).toBe("interrupted by a restart");
    expect(h.agents.buildRequests[0]).toMatchObject({ resume: "ses-old" });
    expect(h.agents.buildRequests[0]!.prompt).toContain("The runner restarted");
  });

  it("a git error inside a stage parks the run with it", async () => {
    h = await harness();
    h.repo.branch = async () => {
      throw new Error("git is broken");
    };
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(stageLines(run!)).toEqual(["prepare failed"]);
    expect((await lastComment("WEB-1")).body).toContain("git is broken");
  });

  it("a waiting run whose poll keeps failing (GitHub down) stays waiting and is polled again", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    const prStatus = h.gh.prStatus.bind(h.gh);
    h.gh.prStatus = async () => {
      throw new Error("gh: HTTP 502");
    };
    for (let i = 0; i < 4; i++) expect(await h.runner.tick()).toBe(false);
    expect((await runsOf("WEB-1"))[0]!.status).toBe("waiting");
    h.gh.prStatus = prStatus;
    h.gh.prs.get("https://github.com/acme/web/pull/1")!.state = "MERGED";
    await h.runner.tick();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("merged");
  });

  it("a stop while an agent runs leaves its stage to resume, not parked", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.agents.builds.push({ ok: false, aborted: true, error: "aborted by user" });
    await h.runner.tick();
    let [run] = await runsOf("WEB-1");
    // The stage is skipped and the next step resumes the session; the runner went on doing so.
    expect(stageLines(run!).slice(0, 3)).toEqual(["prepare succeeded", "build skipped", "build succeeded"]);
    expect(run!.status).toBe("merged");
    expect(h.agents.buildRequests[1]).toMatchObject({ resume: "ses-1" });
  });

  it("a parked run keeps its worktree, and the next attempt builds on it and its PR", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.agents.reviews.push({ structured: { findings: [{ title: "x", severity: "low", detail: "x" }] } });
    h.agents.builds.push({}, { structured: { status: "blocked", summary: "Needs a decision." } });
    await h.runner.tick();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("parked");
    expect(h.repo.worktrees.has("WEB-1")).toBe(true);

    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo", comment: "Do it the simple way." });
    await h.runner.tick();
    const runs = await runsOf("WEB-1");
    const second = runs.find((r) => r.attempt === 2)!;
    expect(second).toMatchObject({ status: "waiting", pr: "https://github.com/acme/web/pull/1" });
    expect(second.stages[0]!.summary).toContain("worktree already there");
    expect(h.agents.buildRequests[2]!.prompt).toContain("An earlier attempt was parked and left work (https://github.com/acme/web/pull/1)");
  });

  it("a waiting run whose task was closed by a person ends, and the PR is left alone", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.runner.tick();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "cancelled" });
    h.repo.behind.add("WEB-1-the-task");
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("closed");
    expect((await task("WEB-1")).status_category).toBe("cancelled");
  });

  it("a hand-off that finds its PR merged already (a restart after the merge) doesn't merge again", async () => {
    h = await harness({ merges: true });
    h.gh.merge = async () => {
      throw new Error("already merged");
    };
    h.gh.prStatus = async () => ({ state: "MERGED", mergeable: "UNKNOWN", headRefName: "WEB-1-the-task" });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect((await task("WEB-1")).status_category).toBe("done");
  });
});

describe("a person moving the task during a run", () => {
  it("cancelled during the run: no merge, the task keeps its status, the run closes", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    // The person cancels the task while the review agent runs.
    const review = h.agents.run.bind(h.agents);
    h.agents.run = async (req) => {
      if (req.prompt.startsWith("Review ")) await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "cancelled" });
      return review(req);
    };
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("closed");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review succeeded"]);
    expect(h.gh.merged).toEqual([]);
    const t = await task("WEB-1");
    expect(t.status_category).toBe("cancelled");
    expect(t.lease_owner).toBeNull();
  });

  it("closed just before the merge: the hand-off skips it", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    h.deps.api.processSettings = (async (space: string) => {
      await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "done" });
      return { space, settings: [{ name: "runner_merges_prs", value: true }] };
    }) as typeof h.deps.api.processSettings;
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("closed");
    expect(stageLines(run!).at(-1)).toBe("hand-off skipped");
    expect(h.gh.merged).toEqual([]);
  });

  it("moved back to To Do: the lease isn't renewed (which would move it to in progress), the run closes, and the next poll starts a new attempt", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    const build = h.agents.run.bind(h.agents);
    let moved = false;
    h.agents.run = async (req) => {
      const r = await build(req);
      if (!moved) {
        moved = true;
        await h.svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo" });
      }
      return r;
    };
    await h.runner.tick();
    let runs = await runsOf("WEB-1");
    expect(runs[0]!.status).toBe("closed");
    expect(stageLines(runs[0]!)).toEqual(["prepare succeeded", "build succeeded"]);
    let t = await task("WEB-1");
    expect(t.status_category).toBe("todo");
    expect(t.lease_owner).toBeNull();
    expect((await lastComment("WEB-1")).body).toContain("moved back to To Do");

    await h.runner.tick();
    runs = await runsOf("WEB-1");
    expect(runs.find((r) => r.attempt === 2)!.status).toBe("waiting");
  });
});

describe("errors around runs", () => {
  it("a run's errors outside its stages are a poll apart, and three park it", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    // A stage kind the server refuses: an error outside the stages' own handling, on every try.
    const startStage = h.deps.api.startStage.bind(h.deps.api);
    h.deps.api.startStage = async () => {
      throw new Error("refused");
    };
    expect(await h.runner.tick()).toBe(false);
    expect(await h.runner.tick()).toBe(false);
    expect((await h.deps.api.getRun(opened.id)).status).toBe("active");
    expect(await h.runner.tick()).toBe(false);
    h.deps.api.startStage = startStage;
    expect((await h.deps.api.getRun(opened.id)).status).toBe("parked");
    expect((await lastComment("WEB-1")).body).toContain("refused");
  });

  it("a run whose task no longer exists is ended, and the runner goes on to other work", async () => {
    h = await harness();
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    // As scaffold lists a run whose task was deleted: no ref.
    const openRuns = h.deps.api.openRuns.bind(h.deps.api);
    h.deps.api.openRuns = async (runner) => (await openRuns(runner)).map((r) => (r.id === opened.id ? { ...r, task: { ...r.task, ref: null, title: null } } : r));
    expect(await h.runner.tick()).toBe(true);
    expect((await h.deps.api.getRun(opened.id)).status).toBe("closed");
    expect((await runsOf("WEB-2"))[0]!.status).toBe("waiting");
  });

  it("a run that can't be parked (its task unreadable) is ended rather than blocking the runner", async () => {
    h = await harness();
    await h.deps.api.claimTask("WEB-1", 60);
    const opened = await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    const getTask = h.deps.api.getTask.bind(h.deps.api);
    h.deps.api.getTask = async (ref) => {
      if (ref === "WEB-1" || ref === opened.task.id) throw new Error("GET /api/tasks: 404 NOT_FOUND");
      return getTask(ref);
    };
    for (let i = 0; i < 3; i++) expect(await h.runner.tick()).toBe(false);
    expect((await h.deps.api.getRun(opened.id)).status).toBe("failed");
    expect(await h.runner.tick()).toBe(true);
    expect((await runsOf("WEB-2"))[0]!.status).toBe("waiting");
  });

  it("a build session not recorded as the agent started is recorded when it ends, so follow-ups resume it", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    const updateRun = h.deps.api.updateRun.bind(h.deps.api);
    let fail = true;
    h.deps.api.updateRun = async (id, input) => {
      if (fail && input.build_session_id) {
        fail = false;
        throw new ScaffoldApiError(503, "HTTP_503", "unavailable");
      }
      return updateRun(id, input);
    };
    h.agents.reviews.push({ structured: { findings: [{ title: "x", severity: "low", detail: "x" }] } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run).toMatchObject({ status: "waiting", build_session_id: "ses-1" });
    expect(h.agents.buildRequests[1]).toMatchObject({ resume: "ses-1" });
  });

  it("a run that can't be opened hands the claimed task back to To Do", async () => {
    h = await harness();
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    const openRun = h.deps.api.openRun.bind(h.deps.api);
    h.deps.api.openRun = async () => {
      throw new Error("refused");
    };
    await expect(h.runner.tick()).rejects.toThrow("refused");
    let t = await task("WEB-1");
    expect(t.status_category).toBe("todo");
    expect(t.lease_owner).toBeNull();
    h.deps.api.openRun = openRun;
    await h.runner.tick();
    expect((await runsOf("WEB-1"))[0]!.status).toBe("waiting");
  });

  it("a hand-off whose closing writes fail after the merge doesn't hide the error, and the next poll finishes it", async () => {
    h = await harness({ merges: true });
    await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
    const updateTask = h.deps.api.updateTask.bind(h.deps.api);
    let fail = true;
    h.deps.api.updateTask = async (ref, input) => {
      if (fail && input.status === "done") {
        fail = false;
        throw new ScaffoldApiError(503, "HTTP_503", "unavailable");
      }
      return updateTask(ref, input);
    };
    await expect(h.runner.tick()).rejects.toThrow("unavailable");
    let [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("active");
    expect(stageLines(run!).at(-1)).toBe("hand-off running");
    await h.runner.tick();
    [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect(stageLines(run!).slice(-2)).toEqual(["hand-off skipped", "hand-off succeeded"]);
    expect(h.gh.merged).toHaveLength(1);
    expect((await task("WEB-1")).status_category).toBe("done");
  });
});
