// RUN-3 (docs/suite/runner.md §4 and §7, decisions.md D73 to D75): runners over HTTP. A runner
// registers, beats and lists its spaces' released work with its agent token; admins assign and
// unassign spaces (members get 403); runner_merges_prs shows in a space's process settings through
// the server's composition (TaskerNeeds.processSettings).
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { sharedTestDatabase } from "../../tasker-core/test/db.js";

let svc: ServerScaffold;
let drop: () => Promise<void>;

beforeEach(async () => {
  // A file or schema, not :memory:, so Docs gets a data dir beside it.
  const db = await sharedTestDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Released" }, { title: "Not yet", status: "backlog" }] });
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const app = () => {
  const a = new Hono<Env>();
  a.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  a.use("/api/*", createAuthenticate(svc, "token", new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(a);
  return a;
};

const call = async (a: Hono<Env>, method: string, path: string, token: string, body?: unknown) => {
  const res = await a.request(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

const issue = async (actor: string, kind: "agent" | "human", role: "admin" | "member") => (await svc.services.tokens.createToken({ actor, kind, role })).token;

describe("/api/runners", () => {
  it("lets a runner register, beat and list its released work, and an admin assign and unassign its spaces", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const admin = await issue("alice", "human", "admin");

    const reg = await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "0.1.0", sandbox: "scaffold" });
    expect(reg).toMatchObject({ status: 200, body: { name: "sandbox-1", actor: "sandbox-bot", status: "online", spaces: [] } });
    expect((await call(a, "POST", "/api/runners/sandbox-1/heartbeat", runner)).body.status).toBe("online");
    expect((await call(a, "GET", "/api/runners/sandbox-1/work", runner)).body).toEqual({ runner: "sandbox-1", spaces: [] });

    expect((await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", runner)).status).toBe(403);
    const put = await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", admin);
    expect(put).toMatchObject({ status: 200, body: { spaces: [{ key: "WEB", name: "Website", archived: false }] } });
    expect((await call(a, "GET", "/api/runners", runner)).body.map((r: { name: string; spaces: { key: string }[] }) => [r.name, r.spaces.map((s) => s.key)])).toEqual([["sandbox-1", ["WEB"]]]);

    const work = await call(a, "GET", "/api/runners/sandbox-1/work?limit=10", runner);
    expect(work.body.spaces).toEqual([expect.objectContaining({ space: "WEB", runner_merges_prs: false, total: 1, tasks: [expect.objectContaining({ ref: "WEB-1", title: "Released" })] })]);
    expect((await call(a, "GET", "/api/runners/sandbox-1/work?limit=0", runner)).status).toBe(400);

    expect((await call(a, "DELETE", "/api/runners/sandbox-1/spaces/WEB", runner)).status).toBe(403);
    expect((await call(a, "DELETE", "/api/runners/sandbox-1/spaces/WEB", admin)).body.spaces).toEqual([]);
  });

  it("takes a runner's budgets at registration and shows usage against them (RUN-12)", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const member = await issue("bob", "human", "member");
    expect((await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1", run_budget_usd: -1 })).status).toBe(400);
    expect((await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1", task_budget_usd: 2001 })).status).toBe(400);
    // The largest budget fits the column on Postgres too.
    expect((await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1", task_budget_usd: 2000 })).body).toMatchObject({ task_budget_usd: 2000 });
    const reg = await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1", run_budget_usd: 2.5, task_budget_usd: 10 });
    expect(reg.body).toMatchObject({ run_budget_usd: 2.5, task_budget_usd: 10 });
    const usage = await call(a, "GET", "/api/runner-usage", member);
    expect(usage).toMatchObject({ status: 200, body: { windows: [{ key: "5h" }, { key: "7d" }], runners: [{ runner: { name: "sandbox-1" }, run_budget_usd: 2.5, task_budget_usd: 10, open_runs: [] }], total: { "5h": { cost_usd: 0 } } } });
  });

  it("answers a bad body with 400, another actor's name with 409, another's heartbeat with 403 and an unknown runner with 404", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const other = await issue("other-bot", "agent", "member");
    expect((await call(a, "POST", "/api/runners", runner, { name: "sandbox-1" })).status).toBe(400);
    await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1" });
    expect((await call(a, "POST", "/api/runners", other, { name: "sandbox-1", version: "1" })).status).toBe(409);
    expect((await call(a, "POST", "/api/runners/sandbox-1/heartbeat", other)).status).toBe(403);
    expect((await call(a, "GET", "/api/runners/nope", runner)).status).toBe(404);
    expect((await call(a, "GET", "/api/runners/nope/work", runner)).status).toBe(404);
  });

  it("lets an admin remove a runner (RUN-15): 403 for members, 409 while it has an open run, then the name is free", async () => {
    const a = app();
    const runner = await issue("sandbox-bot", "agent", "member");
    const other = await issue("other-bot", "agent", "member");
    const admin = await issue("alice", "human", "admin");
    await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1" });
    await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", admin);
    const run = (await call(a, "POST", "/api/runners/sandbox-1/runs", runner, { task: "WEB-1" })).body;

    expect((await call(a, "DELETE", "/api/runners/sandbox-1", runner)).status).toBe(403);
    expect(await call(a, "DELETE", "/api/runners/sandbox-1", admin)).toMatchObject({ status: 409, body: { hint: expect.stringContaining(`PATCH /api/runs/<run>`) } });
    expect((await call(a, "PATCH", `/api/runs/${run.id}`, runner, { status: "failed" })).status).toBe(200);
    const removed = await call(a, "DELETE", "/api/runners/sandbox-1", admin);
    expect(removed).toMatchObject({ status: 200, body: { name: "sandbox-1", actor: "sandbox-bot", spaces: [{ key: "WEB" }] } });
    expect((await call(a, "DELETE", "/api/runners/sandbox-1", admin)).status).toBe(404);
    expect((await call(a, "GET", "/api/runners", admin)).body).toEqual([]);
    expect((await call(a, "POST", "/api/runners", other, { name: "sandbox-1", version: "2" })).body).toMatchObject({ name: "sandbox-1", actor: "other-bot" });
  });

  it("shows runner_merges_prs in a space's process settings, off by default and set by an admin", async () => {
    const a = app();
    const admin = await issue("alice", "human", "admin");
    const settings = (await call(a, "GET", "/api/spaces/WEB/process", admin)).body.settings;
    expect(settings.find((s: { name: string }) => s.name === "runner_merges_prs")).toMatchObject({ value: false, source: "default" });
    expect((await call(a, "PUT", "/api/spaces/WEB/process", admin, { name: "runner_merges_prs", value: true })).status).toBe(200);
    const runner = await issue("sandbox-bot", "agent", "member");
    await call(a, "POST", "/api/runners", runner, { name: "sandbox-1", version: "1" });
    await call(a, "PUT", "/api/runners/sandbox-1/spaces/WEB", admin);
    expect((await call(a, "GET", "/api/runners/sandbox-1/work", runner)).body.spaces[0].runner_merges_prs).toBe(true);
  });
});
