// GH-8: process settings come from a registry built per container from Tasker's own definitions
// plus TaskerNeeds.processSettings, so another module's settings resolve, show in `process` and
// are set (human admins only) exactly like Tasker's, and names are checked at call time.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { taskerModule } from "../src/index.js";
import { ProcessSettingRegistry } from "../src/entities/playbook/process-setting-registry.js";
import { TASKER_PROCESS_SETTINGS } from "../src/entities/playbook/process-settings.js";
import { freshDatabase, sharedTestDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const extra = [{ name: "pr_merged_moves_to_done", default: false, description: "Moves a task to done when its PRs merge." }];

async function open(processSettings = extra) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const human = await Scaffold.open({ modules: [withNeeds(taskerModule, { processSettings })] as const, databaseUrl: db.url, actor: { id: "alice", kind: "human" } });
  cleanups.push(() => human.close());
  await human.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await human.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "t" }] });
  return human;
}

describe("ProcessSettingRegistry", () => {
  it("lists Tasker's settings, then other modules'", () => {
    const r = new ProcessSettingRegistry([...TASKER_PROCESS_SETTINGS, ...extra]);
    expect(r.names).toEqual(["evidence_required_for_review", "new_tasks_start_in_backlog", "pr_merged_moves_to_done"]);
    expect(r.get("pr_merged_moves_to_done").default).toBe(false);
  });

  it("refuses a name defined twice", () => {
    expect(() => new ProcessSettingRegistry([...TASKER_PROCESS_SETTINGS, TASKER_PROCESS_SETTINGS[0]])).toThrow(/defined twice/);
  });

  it("names the valid settings for an unknown one", () => {
    const r = new ProcessSettingRegistry(TASKER_PROCESS_SETTINGS);
    expect(() => r.get("nope")).toThrow(expect.objectContaining({ code: "VALIDATION", hint: expect.stringContaining("evidence_required_for_review, new_tasks_start_in_backlog") }));
  });
});

describe("another module's process setting", () => {
  it("is listed, set by a human admin, and shown in get_overview and get_task like Tasker's own", async () => {
    const human = await open();
    const listed = (await human.services.processSettings.getProcessSettings({ space: "WEB" })).settings.map((s) => [s.name, s.value, s.source]);
    expect(listed).toContainEqual(["pr_merged_moves_to_done", false, "default"]);

    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_merged_moves_to_done", value: true });
    const set = (await human.services.processSettings.getProcessSettings({ space: "WEB" })).settings.find((s) => s.name === "pr_merged_moves_to_done");
    expect(set).toMatchObject({ value: true, source: "space", description: extra[0]!.description, updated_by: "alice" });

    const ov = await human.services.overview.getOverview();
    expect((ov.spaces.find((s) => s.key === "WEB") as { process?: object }).process).toEqual({ pr_merged_moves_to_done: true });
    expect((await human.services.tasks.getTask("WEB-1")).process).toEqual({ pr_merged_moves_to_done: true });
  });

  it("can't be changed by an agent (D46 (6))", async () => {
    const human = await open();
    const agent = await human.as({ id: "bot", kind: "agent" });
    await expect(agent.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_merged_moves_to_done", value: true })).rejects.toThrow("Only humans");
  });

  it("refuses an unknown name, listing every loaded setting", async () => {
    const human = await open();
    const err = await human.services.processSettings.setProcessSetting({ name: "pr_typo", value: true }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "VALIDATION", hint: "Valid settings: evidence_required_for_review, new_tasks_start_in_backlog, pr_merged_moves_to_done." });
  });

  it("is ignored once its module is no longer loaded: not listed, not shown, not settable", async () => {
    const db = await sharedTestDatabase();
    cleanups.push(db.drop);
    const withIt = await Scaffold.open({ modules: [withNeeds(taskerModule, { processSettings: extra })] as const, databaseUrl: db.url, actor: { id: "alice", kind: "human" } });
    await withIt.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await withIt.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "t" }] });
    await withIt.services.processSettings.setProcessSetting({ space: "WEB", name: "pr_merged_moves_to_done", value: true });
    await withIt.close();

    const bare = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: db.url, actor: { id: "alice", kind: "human" } });
    cleanups.push(() => bare.close());
    expect((await bare.services.processSettings.getProcessSettings({ space: "WEB" })).settings.map((s) => s.name)).toEqual(["evidence_required_for_review", "new_tasks_start_in_backlog"]);
    expect((await bare.services.overview.getOverview()).spaces.find((s) => s.key === "WEB")).not.toHaveProperty("process");
    expect((await bare.services.tasks.getTask("WEB-1")).process).toBeUndefined();
    await expect(bare.services.processSettings.setProcessSetting({ name: "pr_merged_moves_to_done", value: true })).rejects.toThrow(/Unknown process setting/);
  });
});
