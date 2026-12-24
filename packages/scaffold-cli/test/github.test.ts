// `scaffold github ...` over /api/github and /api/spaces/:space/github (PLAT-20, GH-3, D63): the
// connection's token is read from SCAFFOLD_GITHUB_TOKEN or asked for, never taken from argv, and never printed.
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, harness, type Harness } from "./harness.js";

const GOOD = "github_pat_11AAAAAAA0clisecret9fQ2";

let h: Harness;
let root: NodeJS.ProcessEnv;
let member: NodeJS.ProcessEnv;
beforeEach(async () => {
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  // GitHub's GET /user (the server's own fetch; the CLI's goes through the harness).
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("authorization");
    if (String(input) !== "https://api.github.com/user") return new Response("{}", { status: 404 });
    if (auth !== `Bearer ${GOOD}`) return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ login: "octocat" }), { status: 200, headers: { "content-type": "application/json" } });
  });
  h = await harness();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
  member = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken };
  await h.svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
});
afterEach(async () => {
  await h.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("scaffold github", () => {
  it("connects with a token asked for, shows the status to an admin and a member, and disconnects", async () => {
    expect((await h.run(["github", "status"], { env: member })).out).toBe("GitHub is not connected. An admin connects it with `scaffold github connect`.");

    const connected = await h.run(["github", "connect"], { env: root, secrets: [GOOD] });
    expect(connected.code).toBe(0);
    expect(connected.prompts).toEqual(["GitHub personal access token: "]);
    expect(connected.out).toMatch(/^Connected to GitHub as octocat \(token ending 9fQ2\), status ok\./);
    expect(connected.out).not.toContain(GOOD);

    expect((await h.run(["github", "status"], { env: root })).out).toMatch(/^Connected to GitHub as octocat \(token ending 9fQ2\), status ok\.\n {2}connected by root/);
    expect((await h.run(["github", "status"], { env: member })).out).toBe("Connected to GitHub as octocat.");
    expect(JSON.stringify(JSON.parse((await h.run(["github", "status", "--json"], { env: root })).out))).not.toContain(GOOD);

    expect((await h.run(["github", "disconnect"], { env: member })).err).toMatch(/^FORBIDDEN: .*\n {2}.*`scaffold github disconnect`/);
    expect((await h.run(["github", "disconnect"], { env: root })).out).toBe("Disconnected GitHub. The token is deleted; space repos and pull requests stay.");
  });

  it("reads the token from SCAFFOLD_GITHUB_TOKEN, never from argv, and passes GitHub's refusal on", async () => {
    const fromEnv = await h.run(["github", "connect"], { env: { ...root, SCAFFOLD_GITHUB_TOKEN: GOOD } });
    expect(fromEnv).toMatchObject({ code: 0, prompts: [] });
    expect((await h.run(["github", "connect", GOOD], { env: root })).code).toBe(2);
    const bad = await h.run(["github", "connect"], { env: root, secrets: ["github_pat_wrong"] });
    expect(bad.code).toBe(1);
    expect((await h.run(["github", "connect"], { env: root, secrets: [""] })).err).toMatch(/^VALIDATION: No GitHub token given\./);
  });

  it("shows and clears a space's repo, syncs and backfills when no space has one, and refuses a member's backfill", async () => {
    expect((await h.run(["github", "repo", "show", "WEB"], { env: member })).out).toBe("WEB has no GitHub repo.");
    expect((await h.run(["github", "repo", "clear", "WEB"], { env: root })).out).toBe("WEB had no GitHub repo.");
    expect((await h.run(["github", "repo", "set", "WEB"], { env: root })).code).toBe(2);
    expect((await h.run(["github", "sync"], { env: member })).code).toBe(0);
    expect((await h.run(["github", "backfill"], { env: root })).out).toBe("No non-archived space has a GitHub repo; set one with `scaffold github repo set <SPACE> <owner/name>`.");
    expect((await h.run(["github", "backfill", "WEB"], { env: root })).err).toMatch(/^VALIDATION: WEB has no GitHub repository/);
    expect((await h.run(["github", "backfill"], { env: member })).err).toMatch(/^FORBIDDEN: .*\n {2}.*`scaffold github backfill \[SPACE\]`/);
  });
});
