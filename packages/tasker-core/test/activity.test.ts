import { ActivityLogger, ActorScope, defaultIdGenerator, systemClock } from "@scaffold/platform-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { getActivityShape, TaskerError, TaskerService } from "../src/index.js";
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
  const logger = () => new ActivityLogger(new ActorScope({ id: "elly", kind: "human", display_name: null }), systemClock, defaultIdGenerator, human.services.links);
  /** Logs entries the way another module would: with an explicit subject and no task or space, inside its transaction. */
  async function logAbout(...subjects: string[]) {
    for (const subject of subjects) await human.db.transaction().execute((trx) => logger().log(trx, { subject, action: "edited", summary: `elly edited ${subject}` }));
  }
  /** Stores an entry under a subject as given, bypassing the logger's checks (rows written before them, or by hand). */
  async function storeRaw(subject: string) {
    await human.db
      .insertInto("activity")
      .values({ id: defaultIdGenerator.newId("act"), task_id: null, space_id: null, subject, actor_id: "elly", via: null, action: "edited", summary: `stored ${subject}`, changes: null, created_at: new Date().toISOString() })
      .execute();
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

  it("resolves exact task:// and space:// subjects given by ref, key or id to the stored id form", async () => {
    const task = await human.getTask({ task: "WEB-2" });
    const byTask = (await human.getActivity({ task: "WEB-2" })).entries.map((e) => e.id);
    expect((await human.getActivity({ subject: "task://WEB-2" })).entries.map((e) => e.id)).toEqual(byTask);
    expect((await human.getActivity({ subject: "task://web-2" })).entries.map((e) => e.id)).toEqual(byTask);
    expect((await human.getActivity({ subject: `task://${task.id}` })).entries.map((e) => e.id)).toEqual(byTask);
    const space = (await human.getActivity({ subject: "space://WEB" })).entries;
    expect(space.map((e) => e.action)).toEqual(["space_created"]);
    expect(space[0]!.subject).toMatch(/^space:\/\/spc_/);
  });

  it("answers NOT_FOUND with a hint for an unknown task or space ref, and leaves prefixes as given", async () => {
    for (const subject of ["task://WEB-999", "space://NOPE"]) {
      const err = (await human.getActivity({ subject }).catch((e: unknown) => e)) as TaskerError;
      expect(err).toBeInstanceOf(TaskerError);
      expect(err.code).toBe("NOT_FOUND");
      expect(err.hint).toBeTruthy();
    }
  });

  it("refuses a prefix built from a readable form, which could never match, and names the forms that do", async () => {
    const task = await human.getTask({ task: "WEB-2" });
    const err = await errorOf(human.getActivity({ subject: "task://WEB-2/" }));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain('"task://WEB-2/" can never match');
    expect(err.hint).toBe('Filter by "task://WEB-2" for that object\'s own entries (refs are resolved there), or by "task://" (with another filter, such as space, to narrow it) for every entry of that kind.');
    expect((await errorOf(human.getActivity({ subject: "space://WEB/" }))).code).toBe("VALIDATION");
    // Already stable, unresolvable or not one object plus "/": matched as written.
    expect((await human.getActivity({ subject: `task://${task.id}/` })).entries).toEqual([]);
    expect((await human.getActivity({ subject: "task://WEB-999/" })).entries).toEqual([]);
    expect((await human.getActivity({ subject: "task://WEB-2/x/" })).entries).toEqual([]);
  });

  it("checks a prefix for a fragment and its scheme's case before treating it as a prefix", async () => {
    const fragment = await errorOf(human.getActivity({ subject: "doc://x#a/" }));
    expect(fragment.code).toBe("VALIDATION");
    expect(fragment.hint).toBe('Drop the "#a" part: filter by "doc://x/".');
    // The shape refuses an uppercase scheme; the service does too, for callers that skip the shape.
    const upper = await errorOf(human.services.activity.getActivity({ subject: "DOC://arch/" }));
    expect(upper.code).toBe("VALIDATION");
    expect(upper.hint).toBe('Write the scheme in lowercase: "doc://arch/".');
  });

  it("stores an explicit subject in its stable form, so the filter finds it", async () => {
    const task = await human.getTask({ task: "WEB-2" });
    await logAbout("task://WEB-2", "space://OPS", "https://example.com/x", "doc://arch/a");
    const subjects = (await human.getActivity({ limit: 4 })).entries.map((e) => e.subject);
    expect(subjects[0]).toBe(`task://${task.id}`);
    expect(subjects[1]).toMatch(/^space:\/\/spc_/);
    expect(subjects.slice(2)).toEqual(["https://example.com/x", "doc://arch/a"]);
    expect((await human.getActivity({ subject: "task://WEB-2" })).entries.at(-1)!.summary).toBe("elly edited task://WEB-2");
  });

  it("refuses a link to a missing object, and subjects the filter could never find", async () => {
    const missing = await errorOf(logAbout("task://WEB-999"));
    expect(missing.code).toBe("NOT_FOUND");
    expect(missing.hint).toContain("stable URI");
    for (const [subject, hint] of [
      ["doc://arch/overview#intro", 'Drop the "#intro" part: log the entry under "doc://arch/overview".'],
      ["Doc://arch/overview", 'Write the scheme in lowercase: "doc://arch/overview".'],
      ["task://WEB_2", "task://REF"],
      ["task://", "scheme://target"],
    ]) {
      const err = await errorOf(logAbout(subject!));
      expect(err.code, subject).toBe("VALIDATION");
      expect(err.hint, subject).toContain(hint);
    }
  });

  it("matches the NOT_FOUND fallback case-sensitively, like the filter itself", async () => {
    // A missing object's ref stored as given (by hand: the logger refuses it); another spelling doesn't find it.
    await storeRaw("task://WEB-999");
    expect((await errorOf(human.getActivity({ subject: "task://web-999" }))).code).toBe("NOT_FOUND");
    expect(await subjectsOf("task://WEB-999")).toEqual(["task://WEB-999"]);
  });

  it("matches a stable URI whose object is gone as given, but NOT_FOUND when nothing is stored under it either", async () => {
    // Entries about an object that no longer exists keep its stable URI; the filter still finds them,
    // and the logger adds to them (an entry about the deletion, logged after it).
    await storeRaw("task://tsk_gone");
    await storeRaw("space://spc_gone");
    await logAbout("space://spc_gone");
    expect((await errorOf(logAbout("task://tsk_never"))).code).toBe("NOT_FOUND");
    expect(await subjectsOf("task://tsk_gone")).toEqual(["task://tsk_gone"]);
    expect(await subjectsOf("space://spc_gone")).toEqual(["space://spc_gone", "space://spc_gone"]);
    const err = (await human.getActivity({ subject: "task://tsk_never" }).catch((e: unknown) => e)) as TaskerError;
    expect(err.code).toBe("NOT_FOUND");
    expect(err.message).toBe('"task://tsk_never" not found: no such object, and no activity is recorded under that URI.');
    expect(err.hint).toContain("query_tasks");
  });

  it("refuses a subject with a fragment, since activity is recorded per object", async () => {
    for (const [subject, whole] of [
      ["task://WEB-2#c1", "task://WEB-2"],
      ["doc://arch/overview#intro", "doc://arch/overview"],
      ["task://WEB-2#", "task://WEB-2"],
    ]) {
      const err = (await human.getActivity({ subject }).catch((e: unknown) => e)) as TaskerError;
      expect(err.code, subject).toBe("VALIDATION");
      expect(err.message, subject).toContain("fragment");
      expect(err.hint, subject).toContain(`filter by "${whole}"`);
    }
  });

  it("refuses a malformed task or space link with the resolver's hint", async () => {
    const err = (await human.getActivity({ subject: "task://WEB_2" }).catch((e: unknown) => e)) as TaskerError;
    expect(err.code).toBe("VALIDATION");
    expect(err.hint).toContain("task://REF");
  });

  it("refuses a subject whose scheme isn't lowercase, since it could never match", async () => {
    expect(z.object(getActivityShape).safeParse({ subject: "doc://arch/" }).success).toBe(true);
    expect(z.object(getActivityShape).safeParse({ subject: "DOC://arch/" }).success).toBe(false);
    expect(z.object(getActivityShape).safeParse({ subject: "Task://WEB-2" }).success).toBe(false);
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
