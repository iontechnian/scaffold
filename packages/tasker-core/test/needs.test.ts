// DOCS-7: what Tasker takes from other modules (TaskerNeeds): extra summary and detail enrichers,
// supplied with withNeeds. Fakes stand in for Docs' attachment enrichers, so tasker-core never
// imports docs-core (checked below).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { type TaskAttachment, TaskActivityColumns, taskerModule, type TaskDetailEnricher, type TaskSummaryEnricher } from "../src/index.js";
import { freshDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const attachment: TaskAttachment = {
  id: "att_1",
  uri: "doc://arch/overview",
  kind: "markdown",
  title: "Overview",
  media_type: null,
  content_url: null,
  note: null,
  position: 1024,
  created_by: "elly",
  created_at: "2026-12-02T00:00:00.000Z",
};

describe("TaskerNeeds", () => {
  it("adds other modules' enrichers after Tasker's own, on get_task and on summaries", async () => {
    const seen: string[] = [];
    const detail: TaskDetailEnricher = { detail: async (_db, row) => (seen.push(row.id), { attachments: [attachment] }) };
    const summary: TaskSummaryEnricher = { summaries: async (_db, ids) => new Map(ids.map((id) => [id, { attachment_count: 1 }])) };
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await Scaffold.open({
      modules: [withNeeds(taskerModule, { detailEnrichers: [detail], summaryEnrichers: [summary] })] as const,
      databaseUrl: db.url,
      actor: { id: "elly", kind: "human" },
    });
    cleanups.push(() => svc.close());
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.taskWrites.createTasks({ tasks: [{ title: "Ship it", checklist: ["tests"] }] });
    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task).toMatchObject({ attachments: [attachment], attachment_count: 1, checklist: [expect.objectContaining({ text: "tests" })] });
    expect(seen).toEqual([task.id]);
    expect((await svc.services.tasks.queryTasks({})).tasks[0]).toMatchObject({ attachment_count: 1, checklist: { done: 0, total: 1 } });
  });

  it("TaskActivityColumns places only task:// stable links, without querying for anything else", async () => {
    // Its positive path (task_id and space_id of an existing task) is covered by docs-core's attachments test.
    const untouched = new Proxy({}, { get: () => { throw new Error("queried"); } }) as never;
    const columns = new TaskActivityColumns();
    expect(await columns.columns(untouched, "task://WEB-1")).toEqual({});
    expect(await columns.columns(untouched, "space://spc_1")).toEqual({});
    expect(await columns.columns(untouched, "doc://arch/doc_1")).toEqual({});
  });

  it("tasker-core has no import of docs-core", () => {
    const src = fileURLToPath(new URL("../src", import.meta.url));
    const files = readdirSync(src, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith(".ts"));
    const offenders = files.filter((f) => /@scaffold\/docs-(core|mcp)/.test(readFileSync(join(f.parentPath, f.name), "utf8")));
    expect(offenders.map((f) => f.name)).toEqual([]);
  });
});
