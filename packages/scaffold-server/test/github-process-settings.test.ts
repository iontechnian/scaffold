// GH-8: GitHub's PR automation settings (github.md §7, decisions.md D67) come into Tasker through
// TaskerNeeds.processSettings in modules.ts, so the server lists and sets them over HTTP, shows them
// with where each value comes from, exactly like Tasker's own (`scaffold settings` is tested in scaffold-cli).
import { Hono } from "hono";
import { afterEach, expect, it } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

it("lists and sets them over HTTP and shows where each value comes from", async () => {
  const url = await testDatabaseUrl();
  const svc = await openServer({ databaseUrl: url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login page" }] });

  const app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  app.onError((err, c) => (err instanceof ScaffoldError ? c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400) : c.json({ error: String(err) }, 500)));
  registerApiRoutes(app);
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as any };
  };

  const listed = (await send("GET", "/api/spaces/WEB/process")).body.settings.map((s: { name: string }) => s.name);
  expect(listed).toEqual(["evidence_required_for_review", "new_tasks_start_in_backlog", "pr_opened_moves_to_review", "pr_merged_moves_to_done", "runner_merges_prs"]);
  const set = await send("PUT", "/api/spaces/WEB/process", { name: "pr_opened_moves_to_review", value: true });
  expect(set.status).toBe(200);
  const bad = await send("PUT", "/api/spaces/WEB/process", { name: "pr_typo", value: true });
  expect(bad.status).toBe(400);
  expect(bad.body.hint).toContain("pr_opened_moves_to_review, pr_merged_moves_to_done, runner_merges_prs");
  expect((await svc.services.tasks.getTask("WEB-1")).process).toEqual({ pr_opened_moves_to_review: true });
  // Shown with where each value comes from, as `scaffold settings show` prints it (scaffold-cli).
  expect((await send("PUT", "/api/spaces/WEB/process", { name: "pr_merged_moves_to_done", value: true })).status).toBe(200);
  const shown = (await send("GET", "/api/spaces/WEB/process")).body.settings;
  expect(shown).toEqual(expect.arrayContaining([expect.objectContaining({ name: "pr_merged_moves_to_done", value: true, source: "space" }), expect.objectContaining({ name: "pr_opened_moves_to_review", value: true, source: "space" })]));
  await svc.close();
});
