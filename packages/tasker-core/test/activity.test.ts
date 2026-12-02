import { ActivityLogger, ActorScope, defaultIdGenerator, systemClock } from "@scaffold/platform-core";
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

// PLAT-4 (platform.md §6): every entry can name the URI it is about, and get_activity filters by it.
describe("activity subjects as URIs", () => {
  /** Logs entries the way another module would: with an explicit subject and no task or space. */
  async function logAbout(...subjects: string[]) {
    const logger = new ActivityLogger(new ActorScope({ id: "elly", kind: "human", display_name: null }), systemClock, defaultIdGenerator);
    for (const subject of subjects) await logger.log(human.db, { subject, action: "edited", summary: `elly edited ${subject}` });
  }
  const subjectsOf = async (subject: string) => (await human.getActivity({ subject, limit: 500 })).entries.map((e) => e.subject);

  it("gives Tasker's new entries their task or space by id, and none to entries about neither", async () => {
    const { entries } = await human.getActivity({ limit: 500 });
    const task = await human.getTask({ task: "WEB-2" });
    const web = entries.find((e) => e.action === "space_created" && e.space === "WEB")!;
    expect(web.subject).toMatch(/^space:\/\/spc_/);
    expect(entries.find((e) => e.action === "created" && e.task_ref === "WEB-2")!.subject).toBe(`task://${task.id}`);
    expect(entries.find((e) => e.action === "agent_registered")!.subject).toBeNull();
    // Everything else in the DTO is as before.
    expect(Object.keys(web).sort()).toEqual(["action", "actor", "changes", "created_at", "id", "space", "subject", "summary", "task_ref", "via"]);
  });

  it("filters by an exact subject, and the result matches the task filter", async () => {
    const task = await human.getTask({ task: "WEB-2" });
    await human.addComment({ task: "WEB-2", body: "Looks good" });
    const bySubject = await human.getActivity({ subject: `task://${task.id}` });
    const byTask = await human.getActivity({ task: "WEB-2" });
    expect(bySubject.entries.map((e) => e.id)).toEqual(byTask.entries.map((e) => e.id));
    expect(bySubject.entries.map((e) => e.action)).toEqual(["created", "commented"]);
  });

  it("filters by a prefix ending in /, matching only URIs under it", async () => {
    await logAbout("doc://arch/overview", "doc://arch/api", "doc://archive/old", "doc://arch", "doc://other/x");
    expect(await subjectsOf("doc://arch/")).toEqual(["doc://arch/overview", "doc://arch/api"]);
    expect(await subjectsOf("doc://")).toEqual(["doc://arch/overview", "doc://arch/api", "doc://archive/old", "doc://arch", "doc://other/x"]);
    expect(await subjectsOf("doc://arch")).toEqual(["doc://arch"]);
    expect(await subjectsOf("doc://arch/overview")).toEqual(["doc://arch/overview"]);
    expect((await subjectsOf("task://")).length).toBe(3);
    expect((await subjectsOf("space://")).length).toBe(2);
  });

  it("treats like wildcards and the escape character literally, and matches case-sensitively on both dialects", async () => {
    await logAbout("doc://a_b/1", "doc://axb/2", "doc://50%/3", "doc://500/4", "doc://x!y/5", "doc://ARCH/6", "doc://arch/7");
    expect(await subjectsOf("doc://a_b/")).toEqual(["doc://a_b/1"]);
    expect(await subjectsOf("doc://50%/")).toEqual(["doc://50%/3"]);
    expect(await subjectsOf("doc://x!y/")).toEqual(["doc://x!y/5"]);
    expect(await subjectsOf("doc://a_b/1")).toEqual(["doc://a_b/1"]);
    expect(await subjectsOf("doc://arch/")).toEqual(["doc://arch/7"]);
    expect(await subjectsOf("doc://ARCH/6")).toEqual(["doc://ARCH/6"]);
    expect(await subjectsOf("doc://arch/7")).toEqual(["doc://arch/7"]);
  });

  it("combines the subject filter with the others and keeps cursors working", async () => {
    await logAbout("doc://arch/a");
    const first = await human.getActivity({ subject: "doc://arch/" });
    expect(first.entries.map((e) => e.subject)).toEqual(["doc://arch/a"]);
    await logAbout("doc://arch/b", "doc://other/c");
    const next = await human.getActivity({ subject: "doc://arch/", since: first.cursor! });
    expect(next.entries.map((e) => e.subject)).toEqual(["doc://arch/b"]);
    expect((await human.getActivity({ subject: "doc://arch/", actor: "reviewer" })).entries).toEqual([]);
    expect((await human.getActivity({ subject: "task://", space: "OPS" })).entries.map((e) => e.task_ref)).toEqual(["OPS-1"]);
  });
});
