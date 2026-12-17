// RUN-6 (docs/suite/runner.md §6, decisions.md D82): decision agents. Each decision point has a
// prompt, a schema and a test with a canned reply: the replies each point accepts and refuses, then
// the runner acting on them end to end against the real routes (test/harness.ts), with every
// decision recorded on its run.
import { DECISION_POINTS } from "@scaffold/runner-core";
import { afterEach, describe, expect, it } from "vitest";
import { DECISION_PROMPT_START } from "../src/decisions/decide.js";
import { MERGE_CONFLICT_SCHEMA, mergeConflictCase, mergeConflictReply } from "../src/decisions/merge-conflict.js";
import { OVERLAPPING_TASKS_SCHEMA, decideOverlap, overlappingTasksReply } from "../src/decisions/overlapping-tasks.js";
import { OVERSIZED_TASK_SCHEMA, oversizedTaskCase, oversizedTaskReply } from "../src/decisions/oversized-task.js";
import { REVIEW_FINDING_SCHEMA, reviewFindingCase, reviewFindingReply } from "../src/decisions/review-finding.js";
import { RunContext } from "../src/run/run-context.js";
import { harness, stageLines, type Harness } from "./harness.js";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const task = { ref: "WEB-1", title: "Login", description: "Build the login form.\n\nDone when: it signs in." };
const enumOf = (schema: Record<string, unknown>) => (schema as { properties: { decision: { enum: string[] } } }).properties.decision.enum;

describe("each decision point's schema and canned replies", () => {
  it("offers exactly the decisions runner-core records for the point", () => {
    expect(enumOf(MERGE_CONFLICT_SCHEMA)).toEqual([...DECISION_POINTS.merge_conflict]);
    expect(enumOf(REVIEW_FINDING_SCHEMA)).toEqual([...DECISION_POINTS.review_finding]);
    expect(enumOf(OVERSIZED_TASK_SCHEMA)).toEqual([...DECISION_POINTS.oversized_task]);
    expect(enumOf(OVERLAPPING_TASKS_SCHEMA)).toEqual([...DECISION_POINTS.overlapping_tasks]);
  });

  it("merge_conflict: resolve and park; anything else refused", () => {
    expect(mergeConflictReply.safeParse({ decision: "resolve", reason: "Both added imports.", payload: { summary: "kept both" } }).success).toBe(true);
    expect(mergeConflictReply.safeParse({ decision: "park", reason: "Main removed the feature." }).success).toBe(true);
    expect(mergeConflictReply.safeParse({ decision: "dismiss", reason: "x" }).success).toBe(false);
    expect(mergeConflictReply.safeParse({ decision: "resolve", reason: "" }).success).toBe(false);
    const c = mergeConflictCase(task, "/repo/.worktrees/WEB-1", ["src/a.ts"], { ours: "+ours", theirs: "+theirs", conflict: "<<<<<<<" });
    expect(c).toMatchObject({ point: "merge_conflict", writes: true });
    expect(c.body).toContain("conflicted in: src/a.ts");
    expect(c.body).toContain("+theirs");
  });

  it("review_finding: follow_up, defer with its task, dismiss and park; a defer without its task refused", () => {
    expect(reviewFindingReply.safeParse({ decision: "follow_up", reason: "In scope." }).success).toBe(true);
    expect(reviewFindingReply.safeParse({ decision: "defer", reason: "Later.", payload: { title: "Cache it", description: "Done when: cached." } }).success).toBe(true);
    expect(reviewFindingReply.safeParse({ decision: "defer", reason: "Later." }).success).toBe(false);
    expect(reviewFindingReply.safeParse({ decision: "dismiss", reason: "Wrong." }).success).toBe(true);
    expect(reviewFindingReply.safeParse({ decision: "split", reason: "x" }).success).toBe(false);
    const c = reviewFindingCase(task, "https://github.com/acme/web/pull/1", { finding: { title: "Use a map", severity: "low", detail: "A map is faster." }, reason: "Out of scope." }, "+diff", null);
    expect(c).toMatchObject({ point: "review_finding", key: "finding:Use a map" });
    expect(c.writes).toBeFalsy();
    expect(c.body).toContain("A map is faster.");
    expect(c.body).toContain("Out of scope.");
  });

  it("oversized_task: split into 2 to 8 parts, or park", () => {
    const part = (n: number) => ({ title: `Part ${n}`, description: `Done when: ${n}.` });
    expect(oversizedTaskReply.safeParse({ decision: "split", reason: "Two forms.", payload: { tasks: [part(1), { ...part(2), after_previous: true }] } }).success).toBe(true);
    expect(oversizedTaskReply.safeParse({ decision: "split", reason: "One.", payload: { tasks: [part(1)] } }).success).toBe(false);
    expect(oversizedTaskReply.safeParse({ decision: "park", reason: "Needs the person." }).success).toBe(true);
    const c = oversizedTaskCase(task, [], { kind: "stuck", retryLimit: 2, summary: "CI red: test" }, "https://github.com/acme/web/pull/1", null);
    expect(c.body).toContain("retry limit (2 follow-ups");
    expect(c.body).toContain("PR stays open");
  });

  it("the JSON schemas carry the zod limits, so the structured output steers clear of a reply the runner refuses", () => {
    type Props = Record<string, { maxLength?: number; minItems?: number; maxItems?: number; properties?: Props; items?: { properties: Props } }>;
    const props = (schema: Record<string, unknown>) => (schema as { properties: Props }).properties;
    for (const s of [MERGE_CONFLICT_SCHEMA, REVIEW_FINDING_SCHEMA, OVERSIZED_TASK_SCHEMA, OVERLAPPING_TASKS_SCHEMA]) expect(props(s).reason!.maxLength).toBe(4000);
    const tasks = props(OVERSIZED_TASK_SCHEMA).payload!.properties!.tasks!;
    expect(tasks).toMatchObject({ minItems: 2, maxItems: 8 });
    expect(tasks.items!.properties).toMatchObject({ title: { maxLength: 300 }, description: { maxLength: 4000 } });
    expect(props(REVIEW_FINDING_SCHEMA).payload!.properties).toMatchObject({ title: { maxLength: 300 }, description: { maxLength: 8000 } });
  });

  it("overlapping_tasks: serialize, parallel or park", () => {
    expect(overlappingTasksReply.safeParse({ decision: "serialize", reason: "Same file." }).success).toBe(true);
    expect(overlappingTasksReply.safeParse({ decision: "parallel", reason: "Different packages." }).success).toBe(true);
    expect(overlappingTasksReply.safeParse({ decision: "resolve", reason: "x" }).success).toBe(false);
  });
});

const runsOf = async (ref: string) => h!.svc.services.runs.listForTask({ task: ref });
const getTask = (ref: string) => h!.svc.services.tasks.getTask({ task: ref });
const lastComment = async (ref: string) => (await getTask(ref)).comments.at(-1)!;

/** WEB-1 built and handed to the person, waiting; WEB-2 out of the way; main moved on with a conflict. */
async function waitingWithConflict() {
  h = await harness();
  await h.runner.tick();
  await h.svc.services.taskWrites.updateTask({ task: "WEB-2", status: "backlog" });
  h.repo.behind.add("WEB-1-the-task");
  h.repo.merges.push("conflict");
  h.repo.merge = { inProgress: true, unmerged: ["src/a.ts"], containsMain: false };
}

describe("merge_conflict: a conflict when catching up a waiting PR", () => {
  it("resolve: the decision agent commits the merge, then the check and a low re-review", async () => {
    await waitingWithConflict();
    h!.agents.decisions.push({ structured: { decision: "resolve", reason: "Both sides added an import.", payload: { summary: "kept both imports" } } });
    h!.agents.onDecision = () => void (h!.repo.merge = { inProgress: false, unmerged: [], containsMain: true });
    await h!.runner.tick();
    h!.repo.behind.clear();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!).slice(5)).toEqual(["follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[5]!.summary).toBe("catch-up: resolved by a decision agent: Both sides added an import.");
    const asked = h!.agents.decisionRequests[0]!;
    expect(asked).toMatchObject({ model: "sonnet", readOnly: false, tracker: false });
    expect(asked.prompt.startsWith(DECISION_PROMPT_START)).toBe(true);
    expect(asked.prompt).toContain("<<<<<<< HEAD");
    // No build session resumed for it; the re-review is low and sees the merge's resolution.
    expect(h!.agents.buildRequests).toHaveLength(1);
    expect(h!.agents.reviewRequests[1]).toMatchObject({ effort: "low" });
    expect(h!.agents.reviewRequests[1]!.prompt).toContain("--first-parent --merges --remerge-diff");
    // Recorded on the run, with its session, model and tokens, counted in the run's totals.
    expect(run!.decisions).toHaveLength(1);
    expect(run!.decisions[0]).toMatchObject({ point: "merge_conflict", decision: "resolve", reason: "Both sides added an import.", model: "claude-opus-test", payload: { summary: "kept both imports", case: "conflict:src/a.ts" } });
    expect(run!.decisions[0]!.usage.input_tokens).toBe(100);
  });

  it("resolve that leaves the merge unfinished parks the run", async () => {
    await waitingWithConflict();
    h!.agents.decisions.push({ structured: { decision: "resolve", reason: "Done." } });
    await h!.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    const q = await lastComment("WEB-1");
    expect(q.kind).toBe("question");
    expect(q.body).toContain("still unmerged: src/a.ts");
    expect(h!.repo.aborted).toBe(1);
  });

  it("park: a question comment with the agent's reason, the task in review", async () => {
    await waitingWithConflict();
    h!.agents.decisions.push({ structured: { decision: "park", reason: "Main removed the login form this PR changes." } });
    await h!.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(run!.decisions.map((d) => d.decision)).toEqual(["park"]);
    const q = await lastComment("WEB-1");
    expect(q.kind).toBe("question");
    expect(q.body).toContain("Main removed the login form this PR changes.");
    expect((await getTask("WEB-1")).status_category).toBe("review");
    expect(h!.repo.aborted).toBe(1);
  });

  it("an unexpected error parks the run with the merge aborted", async () => {
    await waitingWithConflict();
    h!.repo.conflictCase = async () => {
      throw new Error("git merge-base failed");
    };
    await h!.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(run!.stages[5]!.summary).toBe("catch-up: error: git merge-base failed");
    expect(h!.repo.aborted).toBe(1);
    expect((await lastComment("WEB-1")).body).toContain("The merge was aborted in the worktree");
  });
});

describe("review_finding: findings the build agent disputes", () => {
  const findings = [
    { title: "Use a map", severity: "low", detail: "A map is faster." },
    { title: "Add caching", severity: "medium", detail: "Cache the session." },
    { title: "Missing hint", severity: "high", detail: "The error needs a hint." },
  ];

  it("dismissed, deferred to a new task, and upheld (fixed by the same session); the re-review is told", async () => {
    h = await harness({ merges: true });
    h.agents.reviews.push({ structured: { findings } });
    h.agents.builds.push(
      {},
      { structured: { status: "done", summary: "Fixed nothing.", disputed: findings.map((f) => ({ finding: f.title, reason: "Out of scope." })) } },
      { structured: { status: "done", summary: "Added the hint." } },
    );
    h.agents.decisions.push(
      { structured: { decision: "dismiss", reason: "A list of three is fine." } },
      { structured: { decision: "defer", reason: "Caching is its own task.", payload: { title: "Cache the login session", description: "Done when: sessions are cached." } } },
      { structured: { decision: "follow_up", reason: "Hints are a design rule." } },
    );
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("merged");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check succeeded", "review failed", "follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.decisions.map((d) => `${d.point} ${d.decision}`)).toEqual(["review_finding dismiss", "review_finding defer", "review_finding follow_up"]);
    expect(h.agents.decisionRequests.every((r) => r.readOnly === true && r.tracker === false && r.model === "sonnet")).toBe(true);
    expect(h.agents.decisionRequests[0]!.prompt).toContain("A map is faster.");
    // Read-only agents read the task's code in its worktree, not the main checkout they run in.
    expect(h.agents.decisionRequests[0]!.prompt).toContain(`checked out in its worktree, ${h.repo.worktree("WEB-1")}: read its files there`);

    // The deferred finding is a new task in WEB's list.
    const created = await h.svc.services.tasks.queryTasks({ space: "WEB", text: "Cache the login session" });
    expect(created.tasks).toHaveLength(1);
    expect(run!.stages[4]!.summary).toBe(`findings: Fixed nothing. (disputed: 1 dismissed, 1 deferred to ${created.tasks[0]!.ref}, 1 upheld and fixed)`);

    // The upheld one went back to the same session, which can't dispute it again.
    const upheld = h.agents.buildRequests[2]!;
    expect(upheld.resume).toBe("ses-1");
    expect(upheld.prompt).toContain("**Missing hint**: The error needs a hint.");

    // The settlement is on the PR and the task, and the re-review doesn't raise the settled ones.
    expect(h.gh.comments.some((c) => c.body.includes("Dismissed: **Use a map**"))).toBe(true);
    const decided = (await getTask("WEB-1")).comments.find((c) => c.kind === "decision");
    expect(decided?.body).toContain(`Deferred to ${created.tasks[0]!.ref}: **Add caching**`);
    expect(h.agents.reviewRequests[1]!.prompt).toContain('"Use a map", "Add caching". Don\'t raise them again.');
  });

  it("an invalid reply counts as park: recorded as park, the run parked with a question", async () => {
    h = await harness();
    h.agents.reviews.push({ structured: { findings: [findings[1]] } });
    h.agents.builds.push({}, { structured: { status: "done", summary: "Left it.", disputed: [{ finding: "Add caching", reason: "Out of scope." }] } });
    h.agents.decisions.push({ structured: { decision: "defer", reason: "Later." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(run!.decisions[0]).toMatchObject({ point: "review_finding", decision: "park", payload: { invalid_reply: { decision: "defer" }, case: "finding:Add caching" } });
    expect(run!.decisions[0]!.reason).toContain("reply was invalid");
    const q = await lastComment("WEB-1");
    expect(q.kind).toBe("question");
    expect(q.body).toContain('"Add caching": the decision agent\'s reply was invalid');
  });

  it("an upheld finding disputed again parks the run", async () => {
    h = await harness();
    h.agents.reviews.push({ structured: { findings: [findings[2]] } });
    const dispute = { structured: { status: "done", summary: "Left it.", disputed: [{ finding: "Missing hint", reason: "Not needed." }] } };
    h.agents.builds.push({}, dispute, dispute);
    h.agents.decisions.push({ structured: { decision: "follow_up", reason: "Hints are a design rule." } });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect((await lastComment("WEB-1")).body).toContain("disputes them again");
  });
});

describe("oversized_task: a blocked build, or the retry limit", () => {
  const split = {
    structured: {
      decision: "split",
      reason: "The login form and the session store are separate pieces.",
      payload: { tasks: [{ title: "Login form", description: "Done when: the form renders." }, { title: "Session store", description: "Done when: sessions persist.", after_previous: true }] },
    },
  };

  it("split: the parts become subtasks, the task waits for them in To Do, the run closes", async () => {
    h = await harness();
    h.agents.builds.push({ structured: { status: "blocked", summary: "This is two tasks: a form and a session store." } });
    h.agents.decisions.push(split);
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run).toMatchObject({ status: "closed" });
    expect(run!.decisions[0]).toMatchObject({ point: "oversized_task", decision: "split" });
    expect(h.agents.decisionRequests[0]!.prompt).toContain("answered blocked: This is two tasks");
    const t = await getTask("WEB-1");
    expect(t.status_category).toBe("todo");
    expect(t.lease_owner).toBeNull();
    expect(t.subtasks.map((s) => s.title)).toEqual(["Login form", "Session store"]);
    const second = await getTask(t.subtasks[1]!.ref);
    expect(second.depends_on.map((d) => d.ref)).toEqual([t.subtasks[0]!.ref]);
    const c = await lastComment("WEB-1");
    expect(c.kind).toBe("decision");
    expect(c.body).toContain(`${t.subtasks[0]!.ref}: Login form`);
    // The worktree stays for the task's next attempt.
    expect(h.repo.worktrees.has("WEB-1")).toBe(true);
  });

  it("a part already there (a restart after creating it) isn't created twice", async () => {
    h = await harness();
    await h.svc.services.taskWrites.createTasks({ parent: "WEB-1", tasks: [{ title: "Login form" }] });
    h.agents.builds.push({ structured: { status: "blocked", summary: "Two tasks." } });
    h.agents.decisions.push(split);
    // WEB-1 has an open subtask now, so it isn't ready: build it as a forced claim would.
    await h.deps.api.claimTask("WEB-1", 60);
    await h.deps.api.openRun("sandbox-1", { task: "WEB-1" });
    await h.runner.tick();
    const t = await getTask("WEB-1");
    expect(t.subtasks.map((s) => s.title)).toEqual(["Login form", "Session store"]);
  });

  it("the retry limit asks too, with the run's history", async () => {
    h = await harness({ merges: true });
    h.repo.checks.push({ code: 1, output: "FAIL  tests" }, { code: 1, output: "FAIL  tests" }, { code: 1, output: "FAIL  tests" });
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    expect(run!.status).toBe("parked");
    expect(run!.decisions.map((d) => `${d.point} ${d.decision}`)).toEqual(["oversized_task park"]);
    const prompt = h.agents.decisionRequests[0]!.prompt;
    expect(prompt).toContain("reached the retry limit (2 follow-ups");
    expect(prompt).toContain("3. check failed: checks failed: tests");
    expect((await lastComment("WEB-1")).body).toContain("retry limit reached");
  });
});

describe("overlapping_tasks: whether a second task may run beside the first", () => {
  it("parallel only on a valid parallel; recorded on the open run of the task being built", async () => {
    h = await harness();
    await h.runner.tick();
    const [run] = await runsOf("WEB-1");
    const ctx = new RunContext(h.deps, (await h.deps.api.getRun(run!.id)), await h.deps.api.getTask("WEB-1"));
    const side = (ref: string, files: string[]) => ({ task: { ref, title: ref, description: null }, files });
    h.agents.decisions.push({ structured: { decision: "parallel", reason: "Different packages." } }, { structured: { decision: "maybe", reason: "?" } });
    expect(await decideOverlap(ctx, side("WEB-1", ["src/login.ts"]), side("WEB-2", ["src/signup.ts"]))).toEqual({ parallel: true, reason: "Different packages.", asked: true });
    expect((await decideOverlap(ctx, side("WEB-1", ["src/login.ts"]), side("WEB-2", ["src/login.ts"]))).parallel).toBe(false);
    expect(h.agents.decisionRequests[0]!.prompt).toContain("Files it touched before: src/signup.ts");
    const decisions = (await h.deps.api.getRun(run!.id)).decisions;
    expect(decisions.map((d) => d.decision)).toEqual(["parallel", "park"]);
  });
});
