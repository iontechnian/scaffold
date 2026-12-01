import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

// get_activity's task/space filters and labels go through Tasker's ActivitySubjectResolver
// (task.extensions.ts) since the activity entity moved to platform-core (PLAT-2).

let human: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  await human.registerAgent({ id: "reviewer", display_name: "Reviewer" });
  await human.createSpace({ name: "Website", key: "WEB" });
  await human.createSpace({ name: "Infra", key: "OPS" });
  await human.createTasks({ space: "WEB", tasks: [{ title: "Fix login" }, { title: "Fix signup" }] });
  await human.createTasks({ space: "OPS", tasks: [{ title: "Rotate keys" }] });
});

afterEach(async () => {
  await human.close();
  await dropDb();
});

const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as TaskerError;
  }
  throw new Error("expected an error");
};

describe("activity subjects", () => {
  it("labels entries with their task ref and space key, or null when they have none", async () => {
    const { entries } = await human.getActivity({});
    const byAction = (action: string) => entries.filter((e) => e.action === action);
    expect(byAction("agent_registered")[0]).toMatchObject({ task_ref: null, space: null });
    expect(byAction("space_created").map((e) => [e.task_ref, e.space])).toEqual([
      [null, "WEB"],
      [null, "OPS"],
    ]);
    expect(byAction("created").map((e) => [e.task_ref, e.space])).toEqual([
      ["WEB-1", "WEB"],
      ["WEB-2", "WEB"],
      ["OPS-1", "OPS"],
    ]);
  });

  it("filters by task ref, task id and space", async () => {
    const task = await human.getTask({ task: "WEB-2" });
    for (const ref of ["web-2", task.id]) {
      const { entries } = await human.getActivity({ task: ref });
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.every((e) => e.task_ref === "WEB-2")).toBe(true);
    }
    const ops = await human.getActivity({ space: "ops" });
    expect(ops.entries.map((e) => e.action)).toEqual(["space_created", "created"]);
  });

  it("keeps the not-found errors and hints for unknown tasks and spaces", async () => {
    const t = await errorOf(human.getActivity({ task: "WEB-99" }));
    expect(t.code).toBe("NOT_FOUND");
    expect(t.hint).toContain("query_tasks");
    const s = await errorOf(human.getActivity({ space: "NOPE" }));
    expect(s.code).toBe("NOT_FOUND");
    expect(s.hint).toContain("WEB");
  });
});
