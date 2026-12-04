// SCAFF-4: the `new_tasks_start_in_backlog` process setting (where tasks created without a status start).
import { Scaffold } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { taskerModule } from "../src/index.js";
import { StatusRepository } from "../src/entities/status/status.repository.js";
import { freshDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const human = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: db.url, actor: { id: "alice", kind: "human" } });
  cleanups.push(() => human.close());
  const agent = await human.as({ id: "builder", kind: "agent" });
  await human.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await human.services.spaces.createSpace({ name: "Ops", key: "OPS" });
  return { human, agent };
}

const turn = (human: Awaited<ReturnType<typeof open>>["human"], value: boolean | null, space?: string) =>
  human.services.processSettings.setProcessSetting({ name: "new_tasks_start_in_backlog", value, space });

describe("new_tasks_start_in_backlog", () => {
  it("off by default: tasks without a status start in To Do, as before", async () => {
    const { human, agent } = await open();
    const s = (await human.services.processSettings.getProcessSettings({ space: "WEB" })).settings.find((x) => x.name === "new_tasks_start_in_backlog");
    expect(s).toMatchObject({ value: false, source: "default" });
    expect(s!.description).toContain("first backlog status");
    const { created } = await agent.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
    expect(created[0]).toMatchObject({ status: "To Do", status_category: "todo" });
  });

  it("on for a space: tasks and nested subtasks without a status start in Backlog; an explicit status is kept", async () => {
    const { human, agent } = await open();
    await turn(human, true, "WEB");
    const { created } = await agent.services.taskWrites.createTasks({
      space: "WEB",
      tasks: [
        { title: "Login", subtasks: [{ title: "Form", subtasks: [{ title: "Validation" }] }, { title: "Copy", status: "In Progress" }] },
        { title: "Signup", status: "todo" },
        { title: "Billing", status: "To Do" },
      ],
    });
    const status = Object.fromEntries(created.map((t) => [t.title, t.status]));
    expect(status).toEqual({ Login: "Backlog", Form: "Backlog", Validation: "Backlog", Copy: "In Progress", Signup: "To Do", Billing: "To Do" });

    // Subtasks added later under an existing task (the drawer's flow) too.
    const sub = await agent.services.taskWrites.createTasks({ parent: "WEB-2", tasks: [{ title: "Edge case" }] });
    expect(sub.created[0]).toMatchObject({ status: "Backlog", parent_ref: "WEB-2" });

    // Other spaces are unaffected.
    expect((await agent.services.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Backups" }] })).created[0]!.status).toBe("To Do");
  });

  it("resolves like the other settings: instance-wide, a space's own value wins, null falls back", async () => {
    const { human, agent } = await open();
    const statusIn = async (space: string) => (await agent.services.taskWrites.createTasks({ space, tasks: [{ title: "t" }] })).created[0]!.status;
    await turn(human, true);
    expect([await statusIn("WEB"), await statusIn("OPS")]).toEqual(["Backlog", "Backlog"]);
    await turn(human, false, "OPS");
    expect([await statusIn("WEB"), await statusIn("OPS")]).toEqual(["Backlog", "To Do"]);
    await turn(human, null, "OPS");
    expect(await statusIn("OPS")).toBe("Backlog");
  });

  it("picks the first backlog status by position, and falls back to today's rule in a space without one", async () => {
    const { human, agent } = await open();
    await human.services.spaces.createSpace({
      name: "Research",
      key: "RES",
      statuses: [
        { name: "Next", category: "todo" },
        { name: "Ideas", category: "backlog" },
        { name: "Icebox", category: "backlog" },
        { name: "Done", category: "done" },
      ],
    });
    await human.services.spaces.createSpace({
      name: "Flow",
      key: "FLOW",
      statuses: [
        { name: "Doing", category: "in_progress" },
        { name: "Ready", category: "todo" },
        { name: "Shipped", category: "done" },
      ],
    });
    await turn(human, true);
    expect((await agent.services.taskWrites.createTasks({ space: "RES", tasks: [{ title: "a" }] })).created[0]!.status).toBe("Ideas");
    expect((await agent.services.taskWrites.createTasks({ space: "FLOW", tasks: [{ title: "b" }] })).created[0]!.status).toBe("Ready");
  });

  it("shows in get_overview's and get_task's process when on", async () => {
    const { human } = await open();
    await human.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
    await human.services.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Backups" }] });
    await turn(human, true, "WEB");
    const ov = await human.services.overview.getOverview();
    expect(ov.spaces.find((s) => s.key === "WEB")).toMatchObject({ process: { new_tasks_start_in_backlog: true } });
    expect(ov.spaces.find((s) => s.key === "OPS")).not.toHaveProperty("process");
    expect((await human.services.tasks.getTask("WEB-1")).process).toEqual({ new_tasks_start_in_backlog: true });
    expect((await human.services.tasks.getTask("OPS-1")).process).toBeUndefined();
  });

  it("logs the change and is changed by humans only", async () => {
    const { human, agent } = await open();
    await turn(human, true, "WEB");
    const log = await human.services.activity.getActivity({ limit: 5 });
    expect(log.entries.map((e) => e.summary)).toContain('alice turned "new tasks start in backlog" on for WEB');
    await expect(agent.services.processSettings.setProcessSetting({ name: "new_tasks_start_in_backlog", value: false, space: "WEB" })).rejects.toThrow("Only humans");
  });
});

describe("StatusRepository.default", () => {
  const st = (name: string, category: string, position: number) => ({ id: name, space_id: "s", name, category, position, color: null, description: null }) as any;
  const repo = new StatusRepository();
  const statuses = [st("Backlog", "backlog", 0), st("To Do", "todo", 1), st("Done", "done", 2)];

  it("prefers the first backlog status only when asked", () => {
    expect(repo.default(statuses).name).toBe("To Do");
    expect(repo.default(statuses, { preferBacklog: false }).name).toBe("To Do");
    expect(repo.default(statuses, { preferBacklog: true }).name).toBe("Backlog");
    expect(repo.default([st("Doing", "in_progress", 0), st("Done", "done", 1)], { preferBacklog: true }).name).toBe("Doing");
  });
});
