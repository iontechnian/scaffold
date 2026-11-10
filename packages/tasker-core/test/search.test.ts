import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let svc: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  svc = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  await svc.createSpace({ name: "Website", key: "WEB" });
  await svc.createSpace({ name: "Mobile", key: "APP" });
  await svc.createTasks({
    space: "WEB",
    tasks: [
      { title: "Fix login" }, // WEB-1
      { title: "Search bug", description: "Follow-up to WEB-1." }, // WEB-2
      { title: "Unrelated" }, // WEB-3
    ],
  });
  await svc.createTasks({ space: "APP", tasks: [{ title: "Mobile login" }] }); // APP-1
});

afterEach(async () => {
  await svc.close();
  await dropDb();
});

const refs = async (text: string) => (await svc.queryTasks({ text })).tasks.map((t) => t.ref).sort();

describe("text search", () => {
  it("matches a task by its ref", async () => {
    expect(await refs("WEB-3")).toEqual(["WEB-3"]);
    expect(await refs("APP-1")).toEqual(["APP-1"]);
  });

  it("also returns tasks that mention the ref", async () => {
    expect(await refs("WEB-1")).toEqual(["WEB-1", "WEB-2"]);
  });

  it("matches a lower-case ref and ignores surrounding spaces", async () => {
    expect(await refs("  web-3 ")).toEqual(["WEB-3"]);
  });

  it("finds nothing for a ref that doesn't exist", async () => {
    expect(await refs("WEB-99")).toEqual([]);
  });

  it("plain text still searches title and description", async () => {
    expect(await refs("LOGIN")).toEqual(["APP-1", "WEB-1"]);
    expect(await refs("follow-up")).toEqual(["WEB-2"]);
  });
});
