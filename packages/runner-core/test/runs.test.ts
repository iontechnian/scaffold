// RUN-4 (docs/suite/runner.md §5 to §7, decisions.md D74, D75, D78): runs, their stages and
// decisions. A runner opens a run for a task of one of its spaces, records stages, usage and
// decisions, moves it through its statuses and lists its open runs; anyone reads a task's runs; every
// change is logged in the task's history.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { RUNNER_PROCESS_SETTINGS, runnerModule } from "../src/index.js";
import { usageText } from "../src/entities/run/run-usage.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** As the server composes it; runner sandbox-1 (token sandbox-bot) works in WEB, which has WEB-1 and WEB-2; APP-1 is elsewhere. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.spaces.createSpace({ name: "Mobile", key: "APP" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
  await s.taskWrites.createTasks({ space: "APP", tasks: [{ title: "Icons" }] });
  const issue = async (actor: string) => (await svc.authenticate((await s.tokens.createToken({ actor, kind: "agent", role: "member" })).token))!;
  const runner = await issue("sandbox-bot");
  await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
  await s.runnerSpaces.assign("sandbox-1", "WEB");
  return { svc, runner, issue };
}

type Svc = Awaited<ReturnType<typeof open>>["svc"];
const taskHistory = async (svc: Svc, task: string) => (await svc.services.activity.getActivity({ task })).entries.filter((e) => e.action.startsWith("run_")).map((e) => e.summary);

describe("runs", () => {
  it("opens a run, records its stages, usage and a decision, hands it over and ends it, all in the task's history", async () => {
    const { svc, runner } = await open();
    const r = runner.services;
    const run = await r.runs.open("sandbox-1", { task: "WEB-1" });
    expect(run).toMatchObject({ task: { ref: "WEB-1", title: "Login", link: "task://WEB-1" }, runner: { name: "sandbox-1", link: "runner://sandbox-1" }, attempt: 1, status: "active", open: true, pr: null, stages: [], decisions: [] });
    expect(run.id).toMatch(/^run_/);

    const prep = await r.runStages.start(run.id, { stage: "prepare", status: "succeeded" });
    expect(prep).toMatchObject({ seq: 1, stage: "prepare", status: "succeeded" });
    expect(prep.ended_at).not.toBeNull();
    const build = await r.runStages.start(run.id, { stage: "build", session_id: "sess-1", model: "claude-opus-4-5" });
    expect(build).toMatchObject({ seq: 2, status: "running", ended_at: null });
    await expect(r.runStages.start(run.id, { stage: "check" })).rejects.toMatchObject({ code: "CONFLICT", hint: expect.stringContaining(build.id) });
    await r.runStages.update(run.id, build.id, { usage: { input_tokens: 1000, output_tokens: 200 } });
    const built = await r.runStages.update(run.id, build.id, { status: "succeeded", usage: { input_tokens: 10_000, output_tokens: 2_000, cache_read_input_tokens: 300, total_cost_usd: 0.42, service_tier: "standard" } as never, summary: "pushed" });
    expect(built.usage).toEqual({ input_tokens: 10_000, output_tokens: 2_000, cache_read_tokens: 300, cache_write_tokens: 0, cost_usd: 0.42 });
    await expect(r.runStages.update(run.id, build.id, { status: "failed" })).rejects.toMatchObject({ code: "CONFLICT" });
    // The same again changes nothing and logs nothing.
    await r.runStages.update(run.id, build.id, { status: "succeeded", summary: "pushed" });

    await r.runs.update(run.id, { pr: "https://github.com/acme/web/pull/7", build_session_id: "sess-1" });
    const decision = await r.runDecisions.record(run.id, { point: "review_finding", decision: "defer", reason: "Out of scope", payload: { title: "Follow-up" }, usage: { input_tokens: 50, total_cost_usd: 0.01 } });
    expect(decision).toMatchObject({ point: "review_finding", decision: "defer", payload: { title: "Follow-up" } });
    await r.runStages.start(run.id, { stage: "hand-off", status: "succeeded" });
    const waiting = await r.runs.update(run.id, { status: "waiting", reason: "PR handed over" });
    expect(waiting).toMatchObject({ status: "waiting", open: true, ended_at: null, pr: "https://github.com/acme/web/pull/7", build_session_id: "sess-1" });
    expect(waiting.usage).toEqual({ input_tokens: 10_050, output_tokens: 2_000, cache_read_tokens: 300, cache_write_tokens: 0, cost_usd: 0.43 });
    expect(waiting.stages.map((st) => [st.seq, st.stage, st.status])).toEqual([[1, "prepare", "succeeded"], [2, "build", "succeeded"], [3, "hand-off", "succeeded"]]);

    expect((await r.runs.listOpen("sandbox-1")).map((x) => x.id)).toEqual([run.id]);
    const merged = await r.runs.update(run.id, { status: "merged" });
    expect(merged).toMatchObject({ status: "merged", open: false });
    expect(merged.ended_at).not.toBeNull();
    expect(await r.runs.listOpen("sandbox-1")).toEqual([]);
    // Anyone reads it, by task and by id.
    expect(await svc.services.runs.listForTask({ task: "task://WEB-1" })).toEqual([merged]);
    expect(await svc.services.runs.get(run.id)).toEqual(merged);

    expect(await taskHistory(svc, "WEB-1")).toEqual([
      "sandbox-bot opened run 1 of WEB-1 on runner sandbox-1",
      "sandbox-bot prepare succeeded in run 1 of WEB-1",
      "sandbox-bot started build in run 1 of WEB-1",
      "sandbox-bot recorded usage of build in run 1 of WEB-1 (1.2k tokens, $0.00)",
      "sandbox-bot build succeeded in run 1 of WEB-1 (12.3k tokens, $0.42): pushed",
      "sandbox-bot updated run 1 of WEB-1: PR https://github.com/acme/web/pull/7, build session sess-1",
      "sandbox-bot recorded decision defer on review finding in run 1 of WEB-1 (50 tokens, $0.01): Out of scope",
      "sandbox-bot hand-off succeeded in run 1 of WEB-1",
      "sandbox-bot moved run 1 of WEB-1 to waiting (PR handed over)",
      "sandbox-bot moved run 1 of WEB-1 to merged",
    ]);
    // Stored under the task's stable link, with the run's id.
    const [entry] = (await svc.services.activity.getActivity({ subject: "task://WEB-1" })).entries.filter((e) => e.action === "run_opened");
    expect(entry).toMatchObject({ subject: expect.stringMatching(/^task:\/\/tsk_/), changes: { run: [null, run.id], status: [null, "active"] } });
  });

  it("numbers attempts per task, refuses a second open run of the same runner and changes to an ended run", async () => {
    const { svc, runner, issue } = await open();
    const r = runner.services;
    const first = await r.runs.open("sandbox-1", { task: "WEB-1" });
    await expect(r.runs.open("sandbox-1", { task: "WEB-1" })).rejects.toMatchObject({ code: "CONFLICT", hint: expect.stringContaining(first.id) });
    // Another runner's open run doesn't block (it may be gone).
    const other = await issue("other-bot");
    await other.services.runners.register({ name: "sandbox-2", version: "1" });
    await svc.services.runnerSpaces.assign("sandbox-2", "WEB");
    expect((await other.services.runs.open("sandbox-2", { task: "WEB-1" })).attempt).toBe(2);

    // Ending a run while a stage runs is refused; an ended run doesn't change.
    const st = await r.runStages.start(first.id, { stage: "build" });
    await expect(r.runs.update(first.id, { status: "parked" })).rejects.toMatchObject({ code: "CONFLICT", hint: expect.stringContaining(st.id) });
    await r.runStages.update(first.id, st.id, { status: "failed", summary: "stuck" });
    await r.runs.update(first.id, { status: "parked", reason: "retry limit reached" });
    await expect(r.runs.update(first.id, { status: "active" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(r.runs.update(first.id, { pr: "https://github.com/acme/web/pull/1" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(r.runStages.start(first.id, { stage: "check" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(r.runDecisions.record(first.id, { point: "oversized_task", decision: "park", reason: "x" })).rejects.toMatchObject({ code: "CONFLICT" });
    // The same status again is no change, even on an ended run.
    expect((await r.runs.update(first.id, { status: "parked" })).status).toBe("parked");

    const third = await r.runs.open("sandbox-1", { task: "WEB-1" });
    expect(third.attempt).toBe(3);
    expect((await svc.services.runs.listForTask({ task: "WEB-1" })).map((x) => [x.attempt, x.runner.name, x.status])).toEqual([
      [1, "sandbox-1", "parked"],
      [2, "sandbox-2", "active"],
      [3, "sandbox-1", "active"],
    ]);
    expect((await r.runs.listOpen("sandbox-1")).map((x) => x.attempt)).toEqual([3]);
    expect((await svc.services.runs.listOpen("sandbox-2")).map((x) => x.attempt)).toEqual([2]);
    expect(await svc.services.runs.listForTask({ task: "WEB-2" })).toEqual([]);
  });

  it("lets only the runner's own actor write, only in its spaces, and checks decisions and ids", async () => {
    const { svc, runner, issue } = await open();
    const r = runner.services;
    await expect(r.runs.open("sandbox-1", { task: "APP-1" })).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold-admin runner assign sandbox-1 APP") });
    await expect(r.runs.open("sandbox-1", { task: "WEB-99" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(r.runs.open("nope", { task: "WEB-1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const other = await issue("other-bot");
    await expect(other.services.runs.open("sandbox-1", { task: "WEB-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Admins read but don't write another actor's runs.
    await expect(svc.services.runs.open("sandbox-1", { task: "WEB-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const run = await r.runs.open("sandbox-1", { task: "WEB-1" });
    await expect(other.services.runs.update(run.id, { status: "failed" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(other.services.runStages.start(run.id, { stage: "build" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(other.services.runDecisions.record(run.id, { point: "merge_conflict", decision: "park", reason: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(r.runDecisions.record(run.id, { point: "merge_conflict", decision: "split", reason: "x" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("resolve, park") });
    // RUN-24: the retry limit has its own point, which may hand the task back; oversized_task may not.
    await expect(r.runDecisions.record(run.id, { point: "oversized_task", decision: "hand_back", reason: "x" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(r.runDecisions.record(run.id, { point: "stuck", decision: "hand_back", reason: "x" })).resolves.toMatchObject({ point: "stuck", decision: "hand_back" });
    await expect(r.runs.get("WEB-1")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(r.runs.get("run_0000000000000000000")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(r.runStages.update(run.id, "rst_0000000000000000000", { status: "failed" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(r.runStages.update(run.id, "nope", { status: "failed" })).rejects.toMatchObject({ code: "VALIDATION" });
    const st = await r.runStages.start(run.id, { stage: "build" });
    await expect(r.runStages.update(run.id, st.id, { status: "running" })).resolves.toMatchObject({ status: "running" });
    // A stage of another run isn't found under this one.
    await r.runStages.update(run.id, st.id, { status: "succeeded" });
    const other2 = await r.runs.open("sandbox-1", { task: "WEB-2" });
    await expect(r.runStages.update(other2.id, st.id, { summary: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps concurrent writes apart: one open run per task and runner, no stage on an ended run", async () => {
    const { runner } = await open();
    const r = runner.services;
    const opens = await Promise.allSettled([r.runs.open("sandbox-1", { task: "WEB-1" }), r.runs.open("sandbox-1", { task: "WEB-1" })]);
    expect(opens.map((o) => o.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await r.runs.listOpen("sandbox-1")).toHaveLength(1);
    const run = (await r.runs.listOpen("sandbox-1"))[0]!;
    // Ending the run and starting a stage at once: whichever comes second sees the other's result.
    await Promise.allSettled([r.runs.update(run.id, { status: "merged" }), r.runStages.start(run.id, { stage: "check" })]);
    const after = await r.runs.get(run.id);
    expect(after.status === "merged" && after.stages.some((st) => st.status === "running")).toBe(false);
  });

  it("refuses runs in an archived space, checks the writer before the reply, and keeps a reason on any change", async () => {
    const { svc, runner, issue } = await open();
    const r = runner.services;
    const run = await r.runs.open("sandbox-1", { task: "WEB-1" });
    const other = await issue("other-bot");
    await expect(other.services.runDecisions.record(run.id, { point: "merge_conflict", decision: "split", reason: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await r.runs.update(run.id, { pr: "https://github.com/acme/web/pull/9", reason: "rebased" });
    expect((await taskHistory(svc, "WEB-1")).at(-1)).toBe("sandbox-bot updated run 1 of WEB-1 (rebased): PR https://github.com/acme/web/pull/9");
    await svc.services.spaces.updateSpace({ space: "WEB", archived: true });
    await expect(r.runs.open("sandbox-1", { task: "WEB-2" })).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("archived") });
  });

  it("counts a resumed session once in a run's totals, and accepts park at every decision point", async () => {
    const { runner } = await open();
    const r = runner.services;
    const run = await r.runs.open("sandbox-1", { task: "WEB-1" });
    const build = await r.runStages.start(run.id, { stage: "build", session_id: "sess-b", usage: { input_tokens: 1000, cache_creation_input_tokens: 40, total_cost_usd: 0.1 } });
    await r.runStages.update(run.id, build.id, { status: "succeeded" });
    await r.runStages.start(run.id, { stage: "review", session_id: "sess-r", status: "succeeded", usage: { input_tokens: 300, total_cost_usd: 0.03 } });
    // The follow-up resumes the build's session, whose result reports the whole session: build plus follow-up.
    await r.runStages.start(run.id, { stage: "follow-up", session_id: "sess-b", status: "succeeded", usage: { input_tokens: 1500, cache_creation_input_tokens: 60, total_cost_usd: 0.15 } });
    await r.runStages.start(run.id, { stage: "check", status: "failed", usage: { input_tokens: 7 } });
    for (const point of ["merge_conflict", "review_finding", "oversized_task", "overlapping_tasks"] as const) {
      await r.runDecisions.record(run.id, { point, decision: "park", reason: "invalid reply", session_id: `sess-d-${point}`, usage: { input_tokens: 1 } });
    }
    const after = await r.runs.get(run.id);
    expect(after.usage).toEqual({ input_tokens: 1500 + 300 + 7 + 4, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 60, cost_usd: 0.18 });
    expect(after.decisions.map((d) => d.decision)).toEqual(["park", "park", "park", "park"]);
  });

  it("keeps a resumed session's spend while a follow-up on it hasn't reported usage", async () => {
    const { runner } = await open();
    const r = runner.services;
    const run = await r.runs.open("sandbox-1", { task: "WEB-1" });
    const build = await r.runStages.start(run.id, { stage: "build", session_id: "sess-b", usage: { input_tokens: 1000, output_tokens: 200, total_cost_usd: 0.1 } });
    await r.runStages.update(run.id, build.id, { status: "succeeded" });
    // A decision taken in the build's session, with smaller totals, listed after every stage by the view.
    await r.runDecisions.record(run.id, { point: "review_finding", decision: "follow_up", reason: "fix it", session_id: "sess-b", usage: { input_tokens: 900 } });
    // The follow-up resumes the build's session and starts before it reports any usage.
    const follow = await r.runStages.start(run.id, { stage: "follow-up", session_id: "sess-b" });
    const build_only = { input_tokens: 1000, output_tokens: 200, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0.1 };
    expect((await r.runs.get(run.id)).usage).toEqual(build_only);
    await r.runStages.update(run.id, follow.id, { status: "failed" });
    expect((await r.runs.get(run.id)).usage).toEqual(build_only);
  });

  it("keeps a deleted task's runs readable by its id", async () => {
    const { svc, runner } = await open();
    const run = await runner.services.runs.open("sandbox-1", { task: "WEB-1" });
    // No service deletes a task today; a row gone from under the runner module is the case covered.
    await (svc.db as never as { deleteFrom(t: string): { where(c: string, o: string, v: string): { execute(): Promise<unknown> } } }).deleteFrom("tasks").where("id", "=", run.task.id).execute();
    const runs = await svc.services.runs.listForTask({ task: `task://${run.task.id}` });
    expect(runs.map((x) => [x.id, x.task.ref, x.task.title])).toEqual([[run.id, null, null]]);
    await expect(svc.services.runs.listForTask({ task: "WEB-1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.services.runs.listForTask({ task: "tsk_nothere" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("writes token counts in short units", () => {
    const u = (input_tokens: number, cost_micros = 0) => usageText({ input_tokens, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_micros });
    expect([u(0), u(999), u(1500, 420_000), u(999_949), u(999_999), u(2_500_000)]).toEqual(["", "999 tokens, $0.00", "1.5k tokens, $0.42", "999.9k tokens, $0.00", "1.0M tokens, $0.00", "2.5M tokens, $0.00"]);
  });
});
