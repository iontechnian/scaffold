// RUN-16 (decisions.md D80, amending D78 (1)): an admin ends another runner's open run when the runner
// can't (its token lost or revoked), refused while the runner is online and, unless it is ended too,
// while a stage runs; both ends are logged in the task's history, and the runner can then be removed.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPEN_RUN_STATUSES, RUN_ENDINGS, RUN_STATUSES, RUNNER_OFFLINE_AFTER_MS, RUNNER_PROCESS_SETTINGS, runnerModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (cleanups.length) await cleanups.pop()!();
});

/** As the server composes it; runner sandbox-1 (token sandbox-bot, a member's agent token) works in WEB, which has WEB-1 and WEB-2. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }] });
  const runner = (await svc.authenticate((await s.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member" })).token))!;
  await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
  await s.runnerSpaces.assign("sandbox-1", "WEB");
  return { svc, runner };
}

/** Moves the clock past the runner's last heartbeat, so it shows as offline. Only `Date` is faked, so the database drivers keep their timers. */
function goSilent() {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + RUNNER_OFFLINE_AFTER_MS + 1000 });
}

type Svc = Awaited<ReturnType<typeof open>>["svc"];
const taskHistory = async (svc: Svc, task: string) => (await svc.services.activity.getActivity({ task })).entries.filter((e) => e.action.startsWith("run_")).map((e) => [e.action, e.summary]);

describe("RunService.end", () => {
  it("offers every status that ends a run", () => {
    expect([...OPEN_RUN_STATUSES, ...RUN_ENDINGS].sort()).toEqual([...RUN_STATUSES].sort());
  });

  it("ends a lost runner's open runs, a running stage with them, in the task's history; then the runner can be removed", async () => {
    const { svc, runner } = await open();
    const r = runner.services;
    const first = await r.runs.open("sandbox-1", { task: "WEB-1" });
    const build = await r.runStages.start(first.id, { stage: "build" });
    const second = await r.runs.open("sandbox-1", { task: "WEB-2" });
    await r.runs.update(second.id, { status: "waiting", pr: "https://github.com/acme/web/pull/9" });

    // While the runner beats, it ends its own runs.
    await expect(svc.services.runs.end(first.id, { reason: "token lost" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringMatching(/^Runner sandbox-1 is online/),
      hint: expect.stringContaining("scaffold-admin token revoke <tok_id>"),
    });

    goSilent();
    // A running stage blocks it unless it is ended too.
    await expect(svc.services.runs.end(first.id, { reason: "token lost" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: `Run ${first.id} can't end while its build stage (${build.id}) is still running.`,
      hint: expect.stringContaining("--stage failed"),
    });
    const ended = await svc.services.runs.end(first.id, { reason: "token lost", stage_status: "failed" });
    expect(ended).toMatchObject({ id: first.id, status: "parked", open: false, stages: [{ id: build.id, status: "failed" }] });
    expect(ended.ended_at).not.toBeNull();
    expect(ended.stages[0]!.ended_at).not.toBeNull();
    expect(await taskHistory(svc, "WEB-1")).toEqual([
      ["run_opened", "sandbox-bot opened run 1 of WEB-1 on runner sandbox-1"],
      ["run_stage_started", "sandbox-bot started build in run 1 of WEB-1"],
      ["run_stage_ended", "Alice ended build as failed in run 1 of WEB-1 (for runner sandbox-1: token lost)"],
      ["run_status_changed", "Alice ended run 1 of WEB-1 as parked (for runner sandbox-1: token lost)"],
    ]);

    // stage_status is ignored with no stage running; any ending may be given, merged and closed only with a PR.
    expect(await svc.services.runs.end(second.id, { status: "closed", reason: "PR closed by hand", stage_status: "skipped" })).toMatchObject({ status: "closed", stages: [] });
    expect((await taskHistory(svc, "WEB-2")).at(-1)).toEqual(["run_status_changed", "Alice ended run 1 of WEB-2 as closed (for runner sandbox-1: PR closed by hand)"]);

    expect(await svc.services.runs.listOpen("sandbox-1")).toEqual([]);
    const removed = await svc.services.runners.remove("sandbox-1");
    expect(removed.name).toBe("sandbox-1");
    // The ended runs stay, naming the runner by id.
    expect(await svc.services.runs.get(first.id)).toMatchObject({ status: "parked", runner: { id: removed.id, link: `runner://${removed.id}` } });
  });

  it("is admin-only, and refuses an ended run and an unknown one", async () => {
    const { svc, runner } = await open();
    const run = await runner.services.runs.open("sandbox-1", { task: "WEB-1" });
    goSilent();
    // The runner's own token is a member's: it ends its runs with PATCH /api/runs/:run instead.
    await expect(runner.services.runs.end(run.id, { reason: "x" })).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold-admin run end") });
    await expect(svc.services.runs.end("run_nope", { reason: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.services.runs.end(run.id, { status: "merged", reason: "x" })).rejects.toMatchObject({ code: "CONFLICT", message: `Run ${run.id} has no PR, so it can't end as merged.` });
    expect(await svc.services.runs.end(run.id, { status: "failed", reason: "sandbox gone" })).toMatchObject({ status: "failed" });
    await expect(svc.services.runs.end(run.id, { reason: "again" })).rejects.toMatchObject({ code: "CONFLICT", message: `Run ${run.id} has already ended (failed).` });
    // And the runner, if it comes back, finds it ended.
    await expect(runner.services.runs.update(run.id, { status: "parked" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("ends a run exactly once when the runner ends it at the same moment", async () => {
    const { svc, runner } = await open();
    const run = await runner.services.runs.open("sandbox-1", { task: "WEB-1" });
    goSilent();
    const results = await Promise.allSettled([svc.services.runs.end(run.id, { reason: "token lost" }), runner.services.runs.update(run.id, { status: "failed" })]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(results.find((x) => x.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    expect((await taskHistory(svc, "WEB-1")).filter(([a]) => a === "run_status_changed")).toHaveLength(1);
  });
});
