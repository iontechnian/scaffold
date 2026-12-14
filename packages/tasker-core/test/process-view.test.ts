// SCAFF-8: get_overview and get_task show process settings the same way, the backlog flag only
// where it has an effect, and get_task reads all of a space's settings in one query (plus the
// space's statuses when the backlog flag is set).
import { Scaffold } from "@scaffold/platform-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { taskerModule } from "../src/index.js";
import { ProcessSettingRegistry } from "../src/entities/playbook/process-setting-registry.js";
import { ProcessSettingRepository } from "../src/entities/playbook/process-setting.repository.js";
import { TASKER_PROCESS_SETTINGS } from "../src/entities/playbook/process-settings.js";
import { spaceProcessSettings } from "../src/entities/playbook/process-view.js";
import { freshDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const human = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: db.url, actor: { id: "alice", kind: "human" } });
  cleanups.push(() => human.close());
  await human.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await human.services.spaces.createSpace({ name: "Ops", key: "OPS" });
  // No backlog-category status, so new_tasks_start_in_backlog does nothing here.
  await human.services.spaces.createSpace({
    name: "Flow",
    key: "FLOW",
    statuses: [
      { name: "Ready", category: "todo" },
      { name: "Doing", category: "in_progress" },
      { name: "Shipped", category: "done" },
    ],
  });
  for (const space of ["WEB", "OPS", "FLOW"]) await human.services.taskWrites.createTasks({ space, tasks: [{ title: "t" }] });
  const set = (name: "evidence_required_for_review" | "new_tasks_start_in_backlog", value: boolean | null, space?: string) =>
    human.services.processSettings.setProcessSetting({ name, value, space });
  const overview = async () => {
    const ov = await human.services.overview.getOverview();
    return { top: ov.process, ...Object.fromEntries(ov.spaces.map((s) => [s.key, (s as { process?: object }).process])) } as Record<string, object | undefined>;
  };
  const taskProcess = async (ref: string) => (await human.services.tasks.getTask(ref)).process;
  return { human, set, overview, taskProcess };
}

describe("process settings in get_overview and get_task", () => {
  it("both show a stored false override, with the value that applies", async () => {
    const { set, overview, taskProcess } = await open();
    await set("evidence_required_for_review", true);
    await set("evidence_required_for_review", false, "OPS");

    const ov = await overview();
    expect(ov.top).toEqual({ evidence_required_for_review: true });
    expect(ov.OPS).toEqual({ evidence_required_for_review: false });
    expect(ov.WEB).toBeUndefined();

    expect(await taskProcess("OPS-1")).toEqual({ evidence_required_for_review: false });
    expect(await taskProcess("WEB-1")).toEqual({ evidence_required_for_review: true });

    // Removing the space's value: the instance value applies again, and OPS's entry goes.
    await set("evidence_required_for_review", null, "OPS");
    expect((await overview()).OPS).toBeUndefined();
    expect(await taskProcess("OPS-1")).toEqual({ evidence_required_for_review: true });
  });

  it("an instance-wide false shows in both too; nothing set shows nothing", async () => {
    const { set, overview, taskProcess } = await open();
    expect((await overview()).top).toBeUndefined();
    expect(await taskProcess("WEB-1")).toBeUndefined();
    await set("evidence_required_for_review", false);
    expect((await overview()).top).toEqual({ evidence_required_for_review: false });
    expect(await taskProcess("WEB-1")).toEqual({ evidence_required_for_review: false });
  });

  it("leaves new_tasks_start_in_backlog out in a space without a backlog status", async () => {
    const { set, overview, taskProcess } = await open();
    await set("new_tasks_start_in_backlog", true);
    expect(await taskProcess("WEB-1")).toEqual({ new_tasks_start_in_backlog: true });
    expect(await taskProcess("FLOW-1")).toBeUndefined();
    // The instance-wide value still shows at the top of get_overview.
    expect((await overview()).top).toEqual({ new_tasks_start_in_backlog: true });

    await set("new_tasks_start_in_backlog", true, "FLOW");
    await set("new_tasks_start_in_backlog", false, "OPS");
    await set("evidence_required_for_review", true, "FLOW");
    const ov = await overview();
    expect(ov.FLOW).toEqual({ evidence_required_for_review: true });
    expect(ov.OPS).toEqual({ new_tasks_start_in_backlog: false });
    expect(await taskProcess("FLOW-1")).toEqual({ evidence_required_for_review: true });
    expect(await taskProcess("OPS-1")).toEqual({ new_tasks_start_in_backlog: false });
  });

  it("get_task reads all of the space's settings in one effectiveAll call", async () => {
    const { set, taskProcess } = await open();
    await set("evidence_required_for_review", true, "WEB");
    await set("new_tasks_start_in_backlog", true);
    const all = vi.spyOn(ProcessSettingRepository.prototype, "effectiveAll");
    const one = vi.spyOn(ProcessSettingRepository.prototype, "effective");
    expect(await taskProcess("WEB-1")).toEqual({ evidence_required_for_review: true, new_tasks_start_in_backlog: true });
    expect(all).toHaveBeenCalledTimes(1);
    expect(one).not.toHaveBeenCalled();
  });

  it("the process settings description says where tasks would otherwise start", async () => {
    const { human } = await open();
    const s = (await human.services.processSettings.getProcessSettings({})).settings.find((x) => x.name === "new_tasks_start_in_backlog");
    expect(s!.description).toContain("instead of its first todo status");
    expect(s!.description).not.toContain("To Do");
  });
});

describe("ProcessSettingRepository.effectiveAll", () => {
  it("returns nothing for an empty list of names, without querying", async () => {
    const db = { selectFrom: vi.fn() } as unknown as Parameters<ProcessSettingRepository["effectiveAll"]>[0];
    expect(await new ProcessSettingRepository(new ProcessSettingRegistry(TASKER_PROCESS_SETTINGS)).effectiveAll(db, null, [])).toEqual({});
    expect(db.selectFrom).not.toHaveBeenCalled();
  });

  it("resolves each setting like effective: space, then instance, then default (through getProcessSettings)", async () => {
    const { human, set } = await open();
    await set("evidence_required_for_review", true);
    await set("evidence_required_for_review", false, "WEB");
    await set("new_tasks_start_in_backlog", true, "OPS");
    const read = async (space?: string) => (await human.services.processSettings.getProcessSettings({ space })).settings.map((s) => [s.name, s.value, s.source]);
    expect(await read("WEB")).toEqual([
      ["evidence_required_for_review", false, "space"],
      ["new_tasks_start_in_backlog", false, "default"],
    ]);
    expect(await read("OPS")).toEqual([
      ["evidence_required_for_review", true, "instance"],
      ["new_tasks_start_in_backlog", true, "space"],
    ]);
    expect(await read()).toEqual([
      ["evidence_required_for_review", true, "instance"],
      ["new_tasks_start_in_backlog", false, "default"],
    ]);
  });
});

describe("spaceProcessSettings", () => {
  it("drops only the backlog flag, and only without a backlog status", () => {
    expect(spaceProcessSettings({ new_tasks_start_in_backlog: true, evidence_required_for_review: false }, false)).toEqual({ evidence_required_for_review: false });
    expect(spaceProcessSettings({ new_tasks_start_in_backlog: false }, true)).toEqual({ new_tasks_start_in_backlog: false });
    expect(spaceProcessSettings({}, false)).toEqual({});
  });
});
