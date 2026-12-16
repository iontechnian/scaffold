// GH-4 (docs/suite/github.md §4, decisions.md D64): a space's GitHub repo over HTTP. Admins set
// (checked with GitHub, here a stubbed fetch), read and clear it; members only read it; the space's
// DTO and the overview show it as `github` through the server's composition (TaskerNeeds.spaceParts).
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const GOOD = "github_pat_11AAAAAAA0reposecret9fQ2";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") dataDir = mkdtempSync(join(tmpdir(), "scaffold-github-repos-route-"));
});
afterAll(() => {
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;

beforeEach(async () => {
  if (dataDir) vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  // GitHub: the viewer, and one repository (any spelling of acme/web, as GitHub matches names).
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${GOOD}`) return json({ message: "Bad credentials" }, 401);
    if (url === "https://api.github.com/user") return json({ login: "octocat" });
    if (url.toLowerCase() === "https://api.github.com/repos/acme/web") {
      return json({ id: 4242, name: "Web", owner: { login: "Acme" }, default_branch: "main", private: true, html_url: "https://github.com/Acme/Web" });
    }
    return json({ message: "Not Found" }, 404);
  });
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
});

afterEach(async () => {
  await svc.close();
  await drop();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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

const issue = async (actor: string, role: "admin" | "member") => (await svc.services.tokens.createToken({ actor, kind: "human", role })).token;

describe("/api/spaces/:space/github", () => {
  it("lets an admin set, read and clear a space's repo, shown on the space and the overview", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    expect((await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" })).body).toMatchObject({ error: "VALIDATION", message: "GitHub isn't connected." });
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });

    expect((await call(a, "GET", "/api/spaces/WEB/github", admin)).body).toMatchObject({ space: "WEB", repo: null });
    const put = await call(a, "PUT", "/api/spaces/web/github", admin, { repo: "acme/web" });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ space: "WEB", repo: "Acme/Web", url: "https://github.com/Acme/Web", repo_id: "4242", default_branch: "main", set_by: "alice" });
    // Two spaces may share one repo.
    expect((await call(a, "PUT", "/api/spaces/APP/github", admin, { repo: "https://github.com/acme/web" })).body.repo).toBe("Acme/Web");

    expect((await call(a, "GET", "/api/spaces/WEB", admin)).body.github).toEqual({ repo: "Acme/Web", url: "https://github.com/Acme/Web" });
    const overview = (await call(a, "GET", "/api/overview", admin)).body;
    expect(overview.spaces.map((s: { key: string; github?: { repo: string } }) => [s.key, s.github?.repo])).toEqual(
      expect.arrayContaining([
        ["WEB", "Acme/Web"],
        ["APP", "Acme/Web"],
      ]),
    );

    const del = await call(a, "DELETE", "/api/spaces/APP/github", admin);
    expect(del.body).toMatchObject({ space: "APP", repo: null });
    expect("github" in (await call(a, "GET", "/api/spaces/APP", admin)).body).toBe(false);
    expect((await call(a, "GET", "/api/spaces/WEB/github", admin)).body.repo).toBe("Acme/Web");
  });

  it("answers an unknown repo and a bad body with 400, an unknown space with 404, and a member's change with 403", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    await call(a, "PUT", "/api/github/connection", admin, { token: GOOD });
    const unknown = await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/nope" });
    expect(unknown).toMatchObject({ status: 400, body: { error: "VALIDATION", hint: expect.stringContaining("Check the spelling") } });
    expect((await call(a, "PUT", "/api/spaces/WEB/github", admin, {})).status).toBe(400);
    expect((await call(a, "GET", "/api/spaces/NOPE/github", admin)).status).toBe(404);

    await call(a, "PUT", "/api/spaces/WEB/github", admin, { repo: "acme/web" });
    const member = await issue("bob", "member");
    expect((await call(a, "GET", "/api/spaces/WEB/github", member)).body.repo).toBe("Acme/Web");
    expect((await call(a, "PUT", "/api/spaces/APP/github", member, { repo: "acme/web" })).status).toBe(403);
    expect((await call(a, "DELETE", "/api/spaces/WEB/github", member)).status).toBe(403);
    expect((await call(a, "GET", "/api/spaces/WEB/github", member)).body.repo).toBe("Acme/Web");
  });
});
