// GH-8: GitHub's PR automation settings (github.md §7, decisions.md D67) come into Tasker through
// TaskerNeeds.processSettings in modules.ts, so the server lists and sets them over HTTP, shows them
// in `process`, and the admin CLI accepts them, exactly like Tasker's own.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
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

it("lists and sets them over HTTP and shows them in process; the built CLI sets them too", async () => {
  // A fresh Postgres schema the CLI's process shares; the temp dir holds the files it writes.
  const dir = mkdtempSync(join(tmpdir(), "scaffold-gh-process-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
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
  await svc.close();

  // Needs the built dist (npm run build).
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
  Object.assign(env, { SCAFFOLD_DATABASE_URL: url, SCAFFOLD_DATA_DIR: dir });
  const admin = (...args: string[]) => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env });
  expect((await admin("process", "set", "pr_merged_moves_to_done", "on", "--space", "WEB")).stdout).toContain("pr_merged_moves_to_done is now on for WEB (from the space).");
  const shown = (await admin("process", "show", "--space", "WEB")).stdout;
  expect(shown).toMatch(/pr_merged_moves_to_done\s+on\s+space/);
  expect(shown).toMatch(/pr_opened_moves_to_review\s+on\s+space/);
}, 30_000);
