// RUN-9 (docs/suite/runner.md §2, decisions.md D83): sandbox definitions over HTTP (admins create and
// edit, members get 403 and read) and from `scaffold-admin sandbox`, in process and from the built CLI;
// RUN-20 (D90): `PUT` and `sandbox apply` store a whole definition.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { runSandboxCommand } from "../src/admin-sandbox.js";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { sharedTestDatabase } from "../../tasker-core/test/db.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const definitionFile = fileURLToPath(new URL("../../../sandbox/definition.json", import.meta.url));

const app = (svc: ServerScaffold) => {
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

describe("scaffold-admin sandbox", () => {
  it("applies, lists and shows definitions from JSON files, in process and from the built CLI", async () => {
    // A fresh Postgres schema the CLI's process shares; the temp dir holds the files it writes.
    const dir = mkdtempSync(join(tmpdir(), "scaffold-admin-sandbox-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const url = db.url;
    const svc = await openServer({ databaseUrl: url, actor: { id: "admin", kind: "human" } });

    const lines: string[] = [];
    const run = (text: string, ...args: string[]) => runSandboxCommand(svc, args, { readBody: async () => text }, (l) => lines.push(l));
    const box = { name: "box", repos: ["acme/site"], image: "node:26", allowlist: ["github.com"], settings: { concurrency: 2, retry_limit: 1 } };
    await run(JSON.stringify(box), "apply");
    expect(lines.pop()).toBe("Created sandbox definition box version 1: clones acme/site.");
    await run(JSON.stringify(box), "apply");
    expect(lines.pop()).toBe("box v1: unchanged");
    const { image: _image, ...noImage } = box;
    await run(JSON.stringify({ ...noImage, setup: ["make"], allowlist: ["github.com", "storage.googleapis.com"], settings: { concurrency: 3 }, expected_version: 1 }), "apply");
    expect(lines.pop()).toBe("box v1 -> v2: image node:26 -> none; setup +make; allowlist +storage.googleapis.com; settings concurrency 2 -> 3, retry_limit 1 -> unset");
    await run("", "show", "box");
    expect(JSON.parse(lines.pop()!)).toMatchObject({ name: "box", version: 2, image: null, setup: ["make"], settings: { concurrency: 3 } });
    await expect(run(JSON.stringify({ name: "x", setpu: [] }), "apply")).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("setpu") });
    await expect(run("{", "apply")).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("not JSON") });
    await expect(run(JSON.stringify({ setup: [] }), "apply")).rejects.toMatchObject({ code: "VALIDATION", message: "The definition has no name." });
    await expect(run("", "apply", "box")).rejects.toMatchObject({ code: "VALIDATION", message: 'sandbox apply: unexpected "box".' });
    await expect(run(JSON.stringify(box), "create")).rejects.toMatchObject({ code: "VALIDATION", message: "sandbox create is gone: use sandbox apply." });
    await expect(run("", "show")).rejects.toMatchObject({ code: "VALIDATION", message: "sandbox show needs <NAME>." });
    await expect(run("", "frobnicate")).rejects.toMatchObject({ code: "VALIDATION", message: "Unknown command: sandbox frobnicate" });

    await svc.close();

    // Needs the built dist (npm run build).
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    Object.assign(env, { SCAFFOLD_DATABASE_URL: url, SCAFFOLD_DATA_DIR: dir });
    const admin = (...args: string[]) => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), ...args], { env });
    expect((await admin("sandbox", "apply", "--file", definitionFile)).stdout).toBe("Created sandbox definition scaffold version 1: clones iontechnian/scaffold.\n");
    expect((await admin("sandbox", "apply", "--file", definitionFile)).stdout).toBe("scaffold v1: unchanged\n");
    // A field and a setting removed from the file are gone from the stored definition, one version later.
    const { image: _i, settings: { retry_limit: _r, ...settings }, ...trimmed } = JSON.parse(readFileSync(definitionFile, "utf8"));
    const trimmedFile = join(dir, "trimmed.json");
    writeFileSync(trimmedFile, JSON.stringify({ ...trimmed, settings }));
    expect((await admin("sandbox", "apply", "--file", trimmedFile)).stdout).toBe("scaffold v1 -> v2: image node:26-bookworm -> none; settings retry_limit 2 -> unset\n");
    const shown = JSON.parse((await admin("sandbox", "show", "scaffold")).stdout);
    expect(shown).toMatchObject({ version: 2, image: null });
    expect(shown.settings).not.toHaveProperty("retry_limit");
    const listed = (await admin("sandbox", "list")).stdout.split("\n").filter(Boolean);
    expect(listed).toEqual([expect.stringMatching(/^box\s+v2\s+clones acme\/site/), expect.stringMatching(/^scaffold\s+v2\s+clones iontechnian\/scaffold/)]);
  }, 30_000);
});
