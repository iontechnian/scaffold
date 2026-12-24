// RUN-9 (docs/suite/runner.md §2, decisions.md D83): sandbox definitions over HTTP (admins create and
// edit, members get 403 and read); RUN-20 (D90): `PUT` stores a whole definition (`scaffold sandbox
// apply` is tested in scaffold-cli).
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { sharedTestDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const app = (svc: ServerScaffold) => {
  const a = new Hono<Env>();
  a.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  a.use("/api/*", createAuthenticate(svc, new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(a);
  return a;
};

describe("/api/sandboxes", () => {
  it("lets an admin create and edit a definition, and anyone signed in read it", async () => {
    const db = await sharedTestDatabase();
    const svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
    cleanups.push(db.drop, () => svc.close());
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    const a = app(svc);
    const issue = async (actor: string, kind: "agent" | "human", role: "admin" | "member") => (await svc.services.tokens.createToken({ actor, kind, role })).token;
    const admin = await issue("elly", "human", "admin");
    const runner = await issue("sandbox-bot", "agent", "member");
    const call = async (method: string, path: string, token: string, body?: unknown) => {
      const res = await a.request(path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as any };
    };

    const created = await call("POST", "/api/sandboxes", admin, { name: "web", spaces: ["WEB"], secrets: ["GH_TOKEN"] });
    expect(created).toMatchObject({ status: 200, body: { name: "web", version: 1, spaces: [{ key: "WEB", repo: null }], secrets: ["GH_TOKEN"] } });
    expect(await call("POST", "/api/sandboxes", runner, { name: "mine" })).toMatchObject({ status: 403, body: { error: "FORBIDDEN" } });
    expect(await call("POST", "/api/sandboxes", admin, { name: "bad", secrets: ["ghp_value"] })).toMatchObject({ status: 400, body: { error: "VALIDATION" } });
    expect(await call("PATCH", "/api/sandboxes/web", runner, { image: "x" })).toMatchObject({ status: 403 });
    expect(await call("PATCH", "/api/sandboxes/web", admin, { image: "node:26-bookworm", settings: { concurrency: 2 } })).toMatchObject({ status: 200, body: { version: 2, image: "node:26-bookworm", runner_settings: { concurrency: 2, retry_limit: 2 } } });
    expect(await call("PATCH", "/api/sandboxes/web", admin, { image: "y", expected_version: 1 })).toMatchObject({ status: 409, body: { error: "CONFLICT" } });
    expect(await call("GET", "/api/sandboxes/web", runner)).toMatchObject({ status: 200, body: { version: 2 } });
    expect(await call("GET", "/api/sandboxes", runner)).toMatchObject({ status: 200, body: [{ name: "web" }] });
    expect(await call("GET", "/api/sandboxes/nope", runner)).toMatchObject({ status: 404 });

    // PUT (RUN-20, D90): the upsert of a whole definition, named by the path.
    expect(await call("PUT", "/api/sandboxes/box", runner, { setup: ["make"] })).toMatchObject({ status: 403, body: { error: "FORBIDDEN" } });
    expect(await call("PUT", "/api/sandboxes/box", admin, { setup: ["make"], settings: { concurrency: 2 } })).toMatchObject({ status: 200, body: { outcome: "created", from_version: null, sandbox: { name: "box", version: 1 } } });
    expect(await call("PUT", "/api/sandboxes/box", admin, { name: "box", setup: ["make"], settings: { concurrency: 2 } })).toMatchObject({ status: 200, body: { outcome: "unchanged", sandbox: { version: 1 } } });
    expect(await call("PUT", "/api/sandboxes/box", admin, { setup: ["make"], expected_version: 1 })).toMatchObject({
      status: 200,
      body: { outcome: "updated", from_version: 1, changes: { settings: [{ concurrency: 2 }, {}] }, sandbox: { version: 2, settings: {} } },
    });
    expect(await call("PUT", "/api/sandboxes/box", admin, { setup: [], expected_version: 1 })).toMatchObject({ status: 409, body: { error: "CONFLICT" } });
    expect(await call("PUT", "/api/sandboxes/box", admin, { name: "web" })).toMatchObject({ status: 400, body: { error: "VALIDATION" } });
    // A body that is missing, isn't JSON or misspells a field fails instead of resetting the definition.
    const raw = async (text: string | undefined) => {
      const res = await a.request("/api/sandboxes/box", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin}` }, body: text });
      return { status: res.status, body: (await res.json()) as any };
    };
    expect(await raw(undefined)).toMatchObject({ status: 400, body: { error: "VALIDATION", message: expect.stringContaining("missing or isn't JSON") } });
    expect(await raw('{"setup": ["ma')).toMatchObject({ status: 400, body: { error: "VALIDATION" } });
    expect(await raw("[]")).toMatchObject({ status: 400, body: { error: "VALIDATION", message: expect.stringContaining("isn't a JSON object") } });
    expect(await call("PUT", "/api/sandboxes/box", admin, { setup: ["make"], allowlists: ["github.com"] })).toMatchObject({ status: 400, body: { error: "VALIDATION" } });
    expect(await call("GET", "/api/sandboxes/box", admin)).toMatchObject({ status: 200, body: { version: 2, setup: ["make"] } });
    expect(await call("PUT", "/api/sandboxes/web", admin, { spaces: ["WEB"], secrets: ["GH_TOKEN"] })).toMatchObject({ status: 200, body: { outcome: "updated", from_version: 2, sandbox: { version: 3, image: null, settings: {} } } });

    // A runner reports the definition and version it was made from.
    expect(await call("POST", "/api/runners", runner, { name: "sandbox-1", version: "1", sandbox: "web", sandbox_version: 2 })).toMatchObject({ status: 200, body: { sandbox: "web", sandbox_version: 2 } });
  });
});
