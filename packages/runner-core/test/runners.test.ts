// RUN-3 (docs/suite/runner.md §4 and §7, decisions.md D73 to D75, D77): runners register, beat and
// are shown online or offline; admins assign them spaces; a runner's released work is the ready
// todo tasks of its spaces, read through Tasker's services, with each space's runner_merges_prs.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RUNNER_PROCESS_SETTINGS, runnerModule, runnerStatus } from "../src/index.js";
// The shared test-database helper (in-memory SQLite, or a fresh Postgres schema).
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  while (cleanups.length) await cleanups.pop()!();
});

/** Opened as the server composes it: Tasker with the runner module's process setting, then the runner module. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), runnerModule] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
  // The runner's own agent token, a member's, as in a sandbox.
  const issue = async (actor: string, kind: "agent" | "human", role: "admin" | "member") =>
    (await svc.authenticate((await svc.services.tokens.createToken({ actor, kind, role })).token))!;
  const runner = await issue("sandbox-bot", "agent", "member");
  return { svc, runner, issue };
}

const summaries = async (svc: Awaited<ReturnType<typeof open>>["svc"], subject: string) =>
  (await svc.services.activity.getActivity({ subject })).entries.map((e) => e.summary);

describe("RunnerService", () => {
  it("registers a runner with its token, online, and registers it again after a restart", async () => {
    const { svc, runner } = await open();
    const r = await runner.services.runners.register({ name: "Sandbox-1", version: "0.1.0", sandbox: "scaffold" });
    expect(r).toMatchObject({ name: "sandbox-1", link: "runner://sandbox-1", version: "0.1.0", sandbox: "scaffold", actor: "sandbox-bot", status: "online", spaces: [] });
    expect(r.id).toMatch(/^rnr_/);
    expect(await svc.services.runners.list()).toEqual([r]);
    expect(await svc.services.runners.get(r.id)).toEqual(r);
    expect(await svc.services.runners.get("runner://sandbox-1")).toEqual(r);

    // The same again is a heartbeat only; a new version is logged.
    await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0", sandbox: "scaffold" });
    const again = await runner.services.runners.register({ name: "sandbox-1", version: "0.2.0" });
    expect(again).toMatchObject({ id: r.id, version: "0.2.0", sandbox: null });
    expect(await summaries(svc, "runner://sandbox-1")).toEqual([
      "sandbox-bot registered runner sandbox-1 (version 0.1.0, sandbox scaffold)",
      "sandbox-bot registered runner sandbox-1 again (version 0.1.0 -> 0.2.0, sandbox scaffold -> none)",
    ]);
    // Stored under the runner's stable link.
    const [entry] = (await svc.services.activity.getActivity({ subject: `runner://${r.id}` })).entries;
    expect(entry!.subject).toBe(`runner://${r.id}`);
    const described = await svc.services.links.describe(["runner://SANDBOX-1", `runner://${r.id}`, "runner://nope"]);
    expect(described.get("runner://SANDBOX-1")).toMatchObject({ exists: true, kind: "runner", title: "sandbox-1", stable: `runner://${r.id}`, readable: "runner://sandbox-1" });
    expect(described.get("runner://nope")!.exists).toBe(false);
  });

  it("refuses a bad name, another actor's name and another actor's heartbeats", async () => {
    const { svc, runner, issue } = await open();
    await expect(runner.services.runners.register({ name: "my runner", version: "1" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("lowercase letters") });
    await runner.services.runners.register({ name: "sandbox-1", version: "1" });
    const other = await issue("other-bot", "agent", "member");
    await expect(other.services.runners.register({ name: "sandbox-1", version: "1" })).rejects.toMatchObject({ code: "CONFLICT", hint: expect.stringContaining("sandbox-bot's token") });
    // A first registration retried by the same actor is registering again, not a conflict.
    const [one, two] = await Promise.all([other.services.runners.register({ name: "other-1", version: "1" }), other.services.runners.register({ name: "other-1", version: "1" })]);
    expect(one.id).toBe(two.id);
    await expect(other.services.runners.heartbeat("sandbox-1")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.services.runners.heartbeat("sandbox-1")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runner.services.runners.heartbeat("sandbox-2")).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("GET /api/runners") });
    await expect(runner.services.runners.get("not a runner")).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("is offline once its heartbeats stop, and online again on the next, which logs nothing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    const { svc, runner } = await open();
    await runner.services.runners.register({ name: "sandbox-1", version: "1" });
    vi.setSystemTime(new Date("2026-12-16T10:01:30Z"));
    expect((await svc.services.runners.get("sandbox-1")).status).toBe("online");
    vi.setSystemTime(new Date("2026-12-16T10:01:31Z"));
    expect((await svc.services.runners.get("sandbox-1")).status).toBe("offline");
    const beat = await runner.services.runners.heartbeat("sandbox-1");
    expect(beat).toMatchObject({ status: "online", last_heartbeat_at: "2026-12-16T10:01:31.000Z", updated_at: "2026-12-16T10:00:00.000Z" });
    expect(await summaries(svc, "runner://sandbox-1")).toHaveLength(1);
  });

  it("computes the status from the last heartbeat", () => {
    expect(runnerStatus("2026-12-16T10:00:00Z", "2026-12-16T10:01:30Z")).toBe("online");
    expect(runnerStatus("2026-12-16T10:00:00Z", "2026-12-16T10:01:30.001Z")).toBe("offline");
  });
});

describe("RunnerSpaceService", () => {
  it("lets an admin assign and unassign spaces, once each, logged under the runner and the space", async () => {
    const { svc, runner } = await open();
    await runner.services.runners.register({ name: "sandbox-1", version: "1" });
    const assigned = await svc.services.runnerSpaces.assign("sandbox-1", "web");
    expect(assigned.spaces).toEqual([{ key: "WEB", name: "Website", archived: false }]);
    await svc.services.runnerSpaces.assign("sandbox-1", "space://WEB");
    expect((await svc.services.runnerSpaces.assign("sandbox-1", "APP")).spaces.map((s) => s.key)).toEqual(["APP", "WEB"]);
    expect((await svc.services.runnerSpaces.unassign("sandbox-1", "APP")).spaces.map((s) => s.key)).toEqual(["WEB"]);
    await svc.services.runnerSpaces.unassign("sandbox-1", "APP");
    expect(await summaries(svc, "runner://sandbox-1")).toEqual([
      "sandbox-bot registered runner sandbox-1 (version 1)",
      "Alice assigned WEB to runner sandbox-1",
      "Alice assigned APP to runner sandbox-1",
      "Alice unassigned APP from runner sandbox-1",
    ]);
    expect((await svc.services.activity.getActivity({ space: "WEB" })).entries.map((e) => e.summary)).toContain("Alice assigned WEB to runner sandbox-1");
  });

  it("refuses members, unknown runners and unknown spaces", async () => {
    const { svc, runner } = await open();
    await runner.services.runners.register({ name: "sandbox-1", version: "1" });
    await expect(runner.services.runnerSpaces.assign("sandbox-1", "WEB")).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold-admin runner assign") });
    await expect(runner.services.runnerSpaces.unassign("sandbox-1", "WEB")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.services.runnerSpaces.assign("sandbox-2", "WEB")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.services.runnerSpaces.assign("sandbox-1", "NOPE")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("ReleasedWorkService", () => {
  it("lists the ready todo tasks of the runner's live spaces, with each space's runner_merges_prs", async () => {
    const { svc, runner } = await open();
    await runner.services.runners.register({ name: "sandbox-1", version: "1" });
    await svc.services.spaces.createSpace({ name: "Old", key: "OLD" });
    for (const space of ["WEB", "APP", "OLD"]) await svc.services.runnerSpaces.assign("sandbox-1", space);
    await svc.services.taskWrites.createTasks({
      space: "WEB",
      tasks: [
        { title: "Released", priority: "high" },
        { title: "Not yet", status: "backlog" },
        { title: "Blocked" },
        { title: "Started", status: "in_progress" },
        { title: "Parent", subtasks: [{ title: "Child" }] },
      ],
    });
    // A backlog status named like the todo category doesn't release its tasks (D73: only the category does).
    await svc.services.statuses.createStatus({ space: "WEB", name: "Todo", category: "backlog" });
    await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Named todo", status: "Todo" }] });
    await svc.services.dependencies.setDependency({ task: "WEB-3", depends_on: "WEB-4" });
    await svc.services.taskWrites.createTasks({ space: "OLD", tasks: [{ title: "Archived space's" }] });
    await svc.services.spaces.updateSpace({ space: "OLD", archived: true });
    await svc.services.processSettings.setProcessSetting({ name: "runner_merges_prs", value: true, space: "APP" });

    const work = await runner.services.releasedWork.list(runner.services, "sandbox-1");
    expect(work.runner).toBe("sandbox-1");
    expect(work.spaces.map((s) => [s.space, s.runner_merges_prs, s.tasks.map((t) => t.title), s.total])).toEqual([
      ["APP", true, [], 0],
      ["WEB", false, ["Released", "Child"], 2],
    ]);
    expect(work.spaces[1]!.tasks[0]).toEqual(expect.objectContaining({ ref: "WEB-1", status: "To Do", priority: "high", lease_owner: null }));
    expect((await runner.services.releasedWork.list(runner.services, "sandbox-1", { limit: 1 })).spaces[1]).toMatchObject({ total: 2, has_more: true });

    // Unassigned spaces drop out; the setting shows with the others.
    await svc.services.runnerSpaces.unassign("sandbox-1", "WEB");
    expect((await runner.services.releasedWork.list(runner.services, "sandbox-1")).spaces.map((s) => s.space)).toEqual(["APP"]);
    const settings = await svc.services.processSettings.getProcessSettings({ space: "APP" });
    expect(settings.settings.find((s) => s.name === "runner_merges_prs")).toMatchObject({ value: true, source: "space" });
  });
});
