// GH-8: update_task's expected_version is checked by the UPDATE itself, so two updates of the same
// version on two connections can't both win. On Postgres (READ COMMITTED) the second waits for the
// first's row lock and then matched nothing; before, it overwrote the first (a lost update, and both
// writes logged). SQLite serializes writers, so the race is Postgres's; it runs there only.
import { Scaffold } from "@scaffold/platform-core";
import { afterEach, expect, it, vi } from "vitest";
import { taskerModule } from "../src/index.js";
import { TaskRepository } from "../src/entities/task/task.repository.js";
import { sharedTestDatabase, testDialect } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (cleanups.length) await cleanups.pop()!();
});

it.skipIf(testDialect !== "postgres")("two updates with the same expected_version on two connections: one wins, the other gets CONFLICT and writes nothing", async () => {
  const shared = await sharedTestDatabase();
  cleanups.push(shared.drop);
  const a = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: shared.url, actor: { id: "alice", kind: "human" } });
  cleanups.push(() => a.close());
  const b = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: shared.url, actor: { id: "bob", kind: "human" } });
  cleanups.push(() => b.close());
  await a.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await a.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
  const { version } = await a.services.tasks.getCompact("WEB-1");

  // Both updates read the task (version v) before either writes: the race a plain read can't see.
  const resolveRow = TaskRepository.prototype.resolveRow;
  let reads = 0;
  let release!: () => void;
  const bothRead = new Promise<void>((r) => (release = r));
  vi.spyOn(TaskRepository.prototype, "resolveRow").mockImplementation(async function (this: TaskRepository, db, ref) {
    const row = await resolveRow.call(this, db, ref);
    if (reads < 2) {
      if (++reads === 2) release();
      await bothRead;
    }
    return row;
  });

  const results = await Promise.allSettled([
    a.services.taskWrites.updateTask({ task: "WEB-1", status: "review", expected_version: version, comment: "from a" }),
    b.services.taskWrites.updateTask({ task: "WEB-1", status: "done", expected_version: version, comment: "from b" }),
  ]);
  vi.restoreAllMocks();
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  expect(failed.reason).toMatchObject({ code: "CONFLICT" });

  const task = await a.services.tasks.getTask("WEB-1");
  expect(task.version).toBe(version + 1);
  expect(task.comments).toHaveLength(1);
  expect(task.recent_activity.filter((e) => e.action === "status_changed")).toHaveLength(1);
});
