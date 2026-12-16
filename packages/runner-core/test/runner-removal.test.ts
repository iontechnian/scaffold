// RUN-15 (decisions.md D79): an admin removes a runner, which frees its name for any actor, drops
// its spaces (logged in each space's history) and logs the removal under the runner's stable
// subject; refused for members and while the runner has an open run. Its ended runs stay.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { RUNNER_PROCESS_SETTINGS, runnerModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** As the server composes it; runner sandbox-1 (token sandbox-bot, a member's agent token) works in WEB and APP. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.spaces.createSpace({ name: "Mobile", key: "APP" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
  const issue = async (actor: string) => (await svc.authenticate((await s.tokens.createToken({ actor, kind: "agent", role: "member" })).token))!;
  const runner = await issue("sandbox-bot");
  const registered = await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
  await s.runnerSpaces.assign("sandbox-1", "WEB");
  await s.runnerSpaces.assign("sandbox-1", "APP");
  return { svc, runner, registered, issue };
}

describe("RunnerService.remove", () => {
  it("frees the name for another actor, drops the spaces and logs it all under the old runner's stable subject", async () => {
    const { svc, registered, issue } = await open();
    const removed = await svc.services.runners.remove("runner://sandbox-1");
    expect(removed).toMatchObject({ id: registered.id, name: "sandbox-1", link: `runner://${registered.id}`, actor: "sandbox-bot" });
    expect(removed.spaces.map((s) => s.key)).toEqual(["APP", "WEB"]);
    expect(await svc.services.runners.list()).toEqual([]);
    await expect(svc.services.runners.get("sandbox-1")).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Another actor registers the name: a new runner, with no spaces.
    const other = await issue("sandbox-bot-2");
    const again = await other.services.runners.register({ name: "sandbox-1", version: "0.2.0" });
    expect(again).toMatchObject({ name: "sandbox-1", actor: "sandbox-bot-2", spaces: [] });
    expect(again.id).not.toBe(registered.id);
    await expect(svc.services.runners.remove(registered.id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const history = (await svc.services.activity.getActivity({ subject: `runner://${registered.id}` })).entries;
    expect(history.map((e) => [e.action, e.summary])).toEqual([
      ["runner_registered", "sandbox-bot registered runner sandbox-1 (version 0.1.0)"],
      ["runner_space_assigned", "Alice assigned WEB to runner sandbox-1"],
      ["runner_space_assigned", "Alice assigned APP to runner sandbox-1"],
      ["runner_space_unassigned", "Alice unassigned WEB from runner sandbox-1 (removing the runner)"],
      ["runner_space_unassigned", "Alice unassigned APP from runner sandbox-1 (removing the runner)"],
      ["runner_removed", "Alice removed runner sandbox-1 (registered by sandbox-bot); its name is free again"],
    ]);
    expect(history.every((e) => e.subject === `runner://${registered.id}`)).toBe(true);
    expect((await svc.services.activity.getActivity({ space: "APP" })).entries.map((e) => e.summary)).toContain("Alice unassigned APP from runner sandbox-1 (removing the runner)");
  });

  it("refuses members, unknown runners, and a runner with an open run until the runner ends it; ended runs stay", async () => {
    const { svc, runner, registered } = await open();
    await expect(runner.services.runners.remove("sandbox-1")).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold-admin runner remove") });
    await expect(svc.services.runners.remove("sandbox-9")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.services.runners.remove("Not a name!")).rejects.toMatchObject({ code: "VALIDATION" });

    const run = await runner.services.runs.open("sandbox-1", { task: "WEB-1" });
    await expect(svc.services.runners.remove("sandbox-1")).rejects.toMatchObject({
      code: "CONFLICT",
      message: `Runner "sandbox-1" has 1 open run: ${run.id} (active).`,
      hint: expect.stringMatching(/sandbox-bot's.*PATCH \/api\/runs\/<run>\/stages\/<stage>/),
    });
    await runner.services.runs.update(run.id, { status: "waiting" });
    await expect(svc.services.runners.remove("sandbox-1")).rejects.toMatchObject({ code: "CONFLICT" });
    // Still there, with its spaces.
    expect((await svc.services.runners.get("sandbox-1")).spaces.map((s) => s.key)).toEqual(["APP", "WEB"]);

    await runner.services.runs.update(run.id, { status: "parked" });
    await svc.services.runners.remove("sandbox-1");
    // The ended run is kept, naming its runner by id now.
    const kept = await svc.services.runs.get(run.id);
    expect(kept).toMatchObject({ status: "parked", runner: { id: registered.id, name: registered.id, link: `runner://${registered.id}` } });
    await expect(runner.services.runners.heartbeat("sandbox-1")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
