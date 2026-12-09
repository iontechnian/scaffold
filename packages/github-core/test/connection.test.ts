// GH-3 (docs/suite/github.md §3, decisions.md D63): the instance's GitHub connection. Connecting
// verifies the token with GitHub and stores it sealed under SCAFFOLD_SECRET_KEY; only human admins
// on their own connection change it; the token is never returned, logged or stored in the clear.
import { randomBytes } from "node:crypto";
import { Scaffold, SecretBox, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitHubModule, type GitHubConnectionDTO } from "../src/index.js";
import { ConnectionRepository } from "../src/entities/connection/connection.repository.js";
import { GitHubClients } from "../src/entities/connection/github-clients.js";
import { readSecretKey } from "../src/entities/connection/secret-key-state.js";
import { FakeGitHub } from "./fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0secretvalue9fQ2";
const newKey = () => randomBytes(32).toString("base64");

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

let fake: FakeGitHub;
let key: string;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  key = newKey();
  vi.stubEnv("SCAFFOLD_SECRET_KEY", key);
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(createGitHubModule({ api: fake.factory }), { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  return svc;
}

type Svc = Awaited<ReturnType<typeof open>>;
const storedRow = (svc: Svc) => (svc as unknown as { opened: { root: { db: never } } }).opened.root.db;

describe("ConnectionService", () => {
  it("connects after GitHub accepts the token, and shows the connection without the token", async () => {
    const svc = await open();
    expect(await svc.services.githubConnection.status()).toMatchObject({ connected: false, status: null, login: null });
    fake.viewerInfo = { login: "octocat", scopes: ["repo", "read:org"], token_expires_at: "2027-03-01T00:00:00.000Z" };

    const dto = await svc.services.githubConnection.connect({ token: ` ${TOKEN}\n` });
    expect(dto).toMatchObject({
      connected: true,
      status: "ok",
      status_reason: null,
      login: "octocat",
      token_last4: "9fQ2",
      scopes: ["repo", "read:org"],
      expires_at: "2027-03-01T00:00:00.000Z",
      connected_by: "alice",
    });
    expect(fake.token).toBe(TOKEN);
    expect(fake.calls.map((c) => c.method)).toEqual(["viewer"]);
    expect(await svc.services.githubConnection.status()).toEqual({ ...dto, repos: [] });
    expect(JSON.stringify(dto)).not.toContain(TOKEN);

    const activity = await svc.services.activity.getActivity({});
    const entry = activity.entries.find((e) => e.action === "github_connected")!;
    expect(entry.summary).toBe("Alice connected GitHub as octocat (token ending 9fQ2, expires 2027-03-01)");
    expect(JSON.stringify(activity)).not.toContain(TOKEN);
  });

  it("stores the token sealed under the key, never in the clear", async () => {
    const svc = await open();
    await svc.services.githubConnection.connect({ token: TOKEN });
    const rows = await (storedRow(svc) as import("kysely").Kysely<any>).selectFrom("github_connection").selectAll().execute();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(JSON.stringify(row)).not.toContain(TOKEN);
    expect(JSON.stringify(row)).not.toContain(TOKEN.slice(0, 20));
    expect(row.token_sealed).toMatch(/^v1\./);
    const box = SecretBox.fromKey(key);
    expect(row.key_id).toBe(box.keyId);
    expect(box.open(row.token_sealed, "github_connection.token")).toBe(TOKEN);
  });

  it("refuses a token GitHub refuses, with GitHub's reason and a hint, and stores nothing", async () => {
    const svc = await open();
    const err = await svc.services.githubConnection.connect({ token: "ghp_wrongwrongwrong" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "VALIDATION", message: expect.stringContaining("GitHub refused the token"), hint: expect.stringContaining("connect again"), details: { reason: "unauthorized" } });
    expect(JSON.stringify(err)).not.toContain("ghp_wrongwrongwrong");
    expect(await svc.services.githubConnection.status()).toMatchObject({ connected: false });
    await expect(svc.services.githubConnection.connect({ token: "  " })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(svc.services.githubConnection.connect({ token: "ghp_a b" })).rejects.toMatchObject({ code: "VALIDATION" });
    // Other failures of the viewer call are about the token too, with the connect hint, not a repository hint.
    for (const reason of ["not_found", "invalid"] as const) {
      fake.failNext("viewer", reason);
      const other = await svc.services.githubConnection.connect({ token: TOKEN }).catch((e: unknown) => e);
      expect(other).toMatchObject({ code: "VALIDATION", message: expect.stringContaining("GitHub couldn't check the token"), hint: expect.stringContaining("connect again"), details: { reason } });
      expect((other as { hint: string }).hint).not.toMatch(/repository name|values given/);
    }
    // GitHub unreachable or rate-limited: BLOCKED, nothing stored.
    fake.failNext("viewer", "unavailable");
    await expect(svc.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({ code: "BLOCKED" });
    fake.failNext("viewer", "rate_limited", "API rate limit exceeded", "2030-01-01T00:00:00.000Z");
    await expect(svc.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({ code: "BLOCKED", details: { reason: "rate_limited" } });
    expect(await svc.services.githubConnection.status()).toMatchObject({ connected: false });
  });

  it("refuses to connect without SCAFFOLD_SECRET_KEY, or with a malformed one, before calling GitHub", async () => {
    const svc = await open();
    vi.stubEnv("SCAFFOLD_SECRET_KEY", undefined);
    await expect(svc.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({
      code: "VALIDATION",
      message: expect.stringContaining("SCAFFOLD_SECRET_KEY"),
      hint: expect.stringContaining("openssl rand -base64 32"),
    });
    vi.stubEnv("SCAFFOLD_SECRET_KEY", "too-short");
    await expect(svc.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("not a valid key") });
    expect(fake.calls).toEqual([]);
  });

  it("shows locked when the key is removed, malformed or changed, and expired past the expiry", async () => {
    const svc = await open();
    fake.viewerInfo = { ...fake.viewerInfo, token_expires_at: "2027-01-01T00:00:00.000Z" };
    await svc.services.githubConnection.connect({ token: TOKEN });
    const status = () => svc.services.githubConnection.status() as Promise<GitHubConnectionDTO>;

    vi.stubEnv("SCAFFOLD_SECRET_KEY", newKey());
    expect(await status()).toMatchObject({ connected: true, status: "locked", status_reason: expect.stringContaining("stored under another SCAFFOLD_SECRET_KEY"), login: "octocat" });
    vi.stubEnv("SCAFFOLD_SECRET_KEY", undefined);
    expect(await status()).toMatchObject({ status: "locked", status_reason: expect.stringContaining("isn't set") });
    vi.stubEnv("SCAFFOLD_SECRET_KEY", "nope");
    expect(await status()).toMatchObject({ status: "locked", status_reason: expect.stringContaining("not a valid key") });
    vi.stubEnv("SCAFFOLD_SECRET_KEY", key);
    expect(await status()).toMatchObject({ status: "ok" });

    // Past the expiry GitHub reported (the test database's clock is the real one, so store an old date).
    await (storedRow(svc) as import("kysely").Kysely<any>).updateTable("github_connection").set({ expires_at: "2020-01-01T00:00:00.000Z" }).execute();
    expect(await status()).toMatchObject({ status: "expired", status_reason: expect.stringContaining("expired at 2020-01-01") });
  });

  it("reconnects with a new token, replacing the old one, and disconnects", async () => {
    const svc = await open();
    await svc.services.githubConnection.connect({ token: TOKEN });
    const second = "ghp_secondtokenvalueAB12";
    fake.validTokens!.add(second);
    fake.viewerInfo = { login: "hubot", scopes: null, token_expires_at: null };
    expect(await svc.services.githubConnection.connect({ token: second })).toMatchObject({ login: "hubot", token_last4: "AB12", scopes: null, expires_at: null });

    expect(await svc.services.githubConnection.disconnect()).toMatchObject({ connected: false, login: null });
    expect(await svc.services.githubConnection.status()).toMatchObject({ connected: false });
    await expect(svc.services.githubConnection.disconnect()).rejects.toMatchObject({ code: "CONFLICT", hint: expect.stringContaining("scaffold-admin github connect") });

    const summaries = (await svc.services.activity.getActivity({})).entries.map((e) => e.summary);
    expect(summaries).toContain("Alice reconnected GitHub as hubot (token ending AB12); it replaces the token ending 9fQ2 (octocat)");
    expect(summaries).toContain("Alice disconnected GitHub (was hubot, token ending AB12)");
    expect(summaries.join("\n")).not.toContain(second);
  });

  it("is admin-only: members get FORBIDDEN and see only connected and login", async () => {
    const svc = await open();
    await svc.services.githubConnection.connect({ token: TOKEN });
    const { token } = await svc.services.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    expect(await bob.services.githubConnection.status()).toEqual({ connected: true, login: "octocat" });
    await expect(bob.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({ code: "FORBIDDEN", message: expect.stringContaining("needs an admin") });
    await expect(bob.services.githubConnection.disconnect()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await svc.services.githubConnection.status()).toMatchObject({ connected: true });
  });

  it("refuses agents and persona connections, admins included", async () => {
    const svc = await open();
    const agent = await svc.as({ id: "admin-bot", kind: "agent" });
    expect(agent.role).toBe("admin");
    await expect(agent.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({ code: "FORBIDDEN", message: expect.stringContaining("admin-bot is an agent") });
    await svc.services.actors.registerAgent({ id: "helper", display_name: "Helper" });
    const persona = await svc.actingAs("helper");
    await expect(persona.services.githubConnection.connect({ token: TOKEN })).rejects.toMatchObject({ code: "FORBIDDEN", message: expect.stringContaining("alice is acting as helper") });
    await svc.services.githubConnection.connect({ token: TOKEN });
    await expect(agent.services.githubConnection.disconnect()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(persona.services.githubConnection.disconnect()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("GitHubClients", () => {
  it("builds the client with the decrypted token, and refuses when not connected, locked or expired", async () => {
    const svc = await open();
    const db = storedRow(svc) as never;
    const clock = { now: () => "2026-12-09T00:00:00.000Z" };
    const clients = new GitHubClients(new ConnectionRepository(), fake.factory, () => readSecretKey(), clock);
    await expect(clients.client(db)).rejects.toMatchObject({ code: "VALIDATION", message: "GitHub isn't connected." });

    fake.viewerInfo = { ...fake.viewerInfo, token_expires_at: "2027-01-01T00:00:00.000Z" };
    await svc.services.githubConnection.connect({ token: TOKEN });
    fake.token = null;
    expect((await (await clients.client(db)).viewer()).data.login).toBe("octocat");
    expect(fake.token).toBe(TOKEN);

    vi.stubEnv("SCAFFOLD_SECRET_KEY", newKey());
    await expect(clients.client(db)).rejects.toMatchObject({ code: "VALIDATION", message: "The GitHub connection is locked.", hint: expect.stringContaining("another SCAFFOLD_SECRET_KEY") });
    vi.stubEnv("SCAFFOLD_SECRET_KEY", key);
    const later = new GitHubClients(new ConnectionRepository(), fake.factory, () => readSecretKey(), { now: () => "2027-02-01T00:00:00.000Z" });
    await expect(later.client(db)).rejects.toMatchObject({ message: "The GitHub connection is expired." });
  });
});
