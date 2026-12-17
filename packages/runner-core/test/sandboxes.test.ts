// RUN-9 (docs/suite/runner.md §2, decisions.md D83): sandbox definitions, created and edited by
// admins, read by anyone signed in, versioned, cloning their spaces' repos by default; a runner
// reports the definition and version it was made from.
import { readFileSync } from "node:fs";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createSandboxShape, RUNNER_PROCESS_SETTINGS, runnerModule, SANDBOX_SETTING_DEFAULTS, type SandboxTaskerServices } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), runnerModule] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
  await svc.services.spaces.createSpace({ name: "Docs", key: "DOC" });
  const issue = async (actor: string, kind: "agent" | "human", role: "admin" | "member") =>
    (await svc.authenticate((await svc.services.tokens.createToken({ actor, kind, role })).token))!;
  const member = await issue("sandbox-bot", "agent", "member");
  return { svc, member };
}

/** Tasker's services as GitHub's space part would fill them: WEB and APP share a repo, DOC has another and is archived. */
const withRepos = (services: SandboxTaskerServices): SandboxTaskerServices => ({
  spaces: {
    async getSpace(ref) {
      const s = await services.spaces.getSpace(ref);
      const repo = { WEB: "acme/site", APP: "acme/site", DOC: "acme/docs" }[s.key];
      return { ...s, ...(repo ? { github: { repo } } : {}), ...(s.key === "DOC" ? { archived: true } : {}) };
    },
  },
});

const summaries = async (svc: Awaited<ReturnType<typeof open>>["svc"], subject: string) =>
  (await svc.services.activity.getActivity({ subject })).entries.map((e) => e.summary);

describe("SandboxService", () => {
  it("creates a definition at version 1, readable by anyone signed in, writable by admins only", async () => {
    const { svc, member } = await open();
    const s = await svc.services.sandboxes.create(svc.services, {
      name: "Web-Box",
      description: "Builds the website",
      spaces: ["web"],
      image: "node:26-bookworm",
      setup: ["npm ci", "npm run build"],
      allowlist: ["Registry.NPMJS.org", "registry.npmjs.org"],
      secrets: ["GH_TOKEN", "GH_TOKEN"],
      settings: { concurrency: 2 },
    });
    expect(s).toMatchObject({
      name: "web-box",
      link: "sandbox://web-box",
      version: 1,
      description: "Builds the website",
      spaces: [{ key: "WEB", name: "Website", archived: false, repo: null }],
      repos: [],
      clone: [],
      image: "node:26-bookworm",
      toolchain: [],
      setup: ["npm ci", "npm run build"],
      allowlist: ["registry.npmjs.org"],
      secrets: ["GH_TOKEN"],
      settings: { concurrency: 2 },
      runner_settings: { ...SANDBOX_SETTING_DEFAULTS, concurrency: 2 },
      created_by: "alice",
      updated_by: "alice",
    });
    expect(s.id).toMatch(/^sbx_/);
    expect(await member.services.sandboxes.get(member.services, "WEB-BOX")).toEqual(s);
    expect(await member.services.sandboxes.get(member.services, `sandbox://${s.id}`)).toEqual(s);
    expect(await member.services.sandboxes.list(member.services)).toEqual([s]);
    expect(await summaries(svc, "sandbox://web-box")).toEqual(["Alice created sandbox definition web-box (version 1)"]);
    expect((await svc.services.links.describe(["sandbox://web-box"])).get("sandbox://web-box")).toMatchObject({ exists: true, kind: "sandbox", stable: `sandbox://${s.id}` });

    await expect(member.services.sandboxes.create(member.services, { name: "mine" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(member.services.sandboxes.update(member.services, "web-box", { image: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.services.sandboxes.create(svc.services, { name: "web-box" })).rejects.toMatchObject({ code: "CONFLICT", hint: expect.stringContaining("sandbox update web-box") });
    await expect(svc.services.sandboxes.create(svc.services, { name: "web box" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(svc.services.sandboxes.create(svc.services, { name: "other", spaces: ["NOPE"] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.services.sandboxes.get(svc.services, "missing")).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("sandbox list") });
  });

  it("refuses secret values and other malformed fields in its shape", () => {
    const shape = z.object(createSandboxShape);
    expect(shape.safeParse({ name: "x", secrets: ["ghp_abc123"] }).success).toBe(false);
    expect(shape.safeParse({ name: "x", secrets: ["GH_TOKEN=ghp_abc"] }).success).toBe(false);
    expect(shape.safeParse({ name: "x", repos: ["https://github.com/acme/site"] }).success).toBe(false);
    expect(shape.safeParse({ name: "x", allowlist: ["https://example.com"] }).success).toBe(false);
    expect(shape.safeParse({ name: "x", settings: { review_effort: "max" } }).success).toBe(false);
    expect(shape.safeParse({ name: "x", settings: { unknown: 1 } }).success).toBe(false);
    // Budgets (RUN-12): an amount in USD above zero.
    expect(shape.safeParse({ name: "x", settings: { run_budget_usd: 0 } }).success).toBe(false);
    expect(shape.safeParse({ name: "x", settings: { task_budget_usd: "5" } }).success).toBe(false);
    // At most $2,000: scaffold stores a reported budget in micro-dollars in a 32-bit integer on Postgres.
    expect(shape.safeParse({ name: "x", settings: { task_budget_usd: 2001 } }).success).toBe(false);
    expect(shape.safeParse({ name: "x", settings: { run_budget_usd: 2.5, task_budget_usd: 10 } }).success).toBe(true);
  });

  it("edits move the version up by one and are logged with what changed; an edit that changes nothing writes nothing", async () => {
    const { svc } = await open();
    await svc.services.sandboxes.create(svc.services, { name: "box", spaces: ["WEB"], settings: { concurrency: 2, retry_limit: 1 } });
    const same = await svc.services.sandboxes.update(svc.services, "box", { spaces: ["WEB"], settings: { retry_limit: 1 } });
    expect(same.version).toBe(1);
    const s = await svc.services.sandboxes.update(svc.services, "box", { spaces: ["APP", "WEB"], setup: ["make"], settings: { concurrency: null, build_model: "sonnet" }, expected_version: 1 });
    expect(s).toMatchObject({
      version: 2,
      spaces: [{ key: "APP" }, { key: "WEB" }],
      setup: ["make"],
      settings: { retry_limit: 1, build_model: "sonnet" },
      runner_settings: { ...SANDBOX_SETTING_DEFAULTS, retry_limit: 1, build_model: "sonnet" },
    });
    await expect(svc.services.sandboxes.update(svc.services, "box", { image: "node:26", expected_version: 1 })).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("version 2, not 1") });
    expect((await svc.services.sandboxes.update(svc.services, "box", { description: null, image: null })).version).toBe(2);

    const [created, edited] = (await svc.services.activity.getActivity({ subject: "sandbox://box" })).entries;
    expect(created!.summary).toBe("Alice created sandbox definition box (version 1)");
    expect(edited!.summary).toBe("Alice edited sandbox definition box (version 1 -> 2: spaces, setup, settings)");
    expect(edited!.changes).toMatchObject({ spaces: [["WEB"], ["APP", "WEB"]], setup: [[], ["make"]], version: [1, 2] });
  });

  it("edits of one definition at once each get their own version", async () => {
    const { svc } = await open();
    await svc.services.sandboxes.create(svc.services, { name: "box" });
    const [a, b] = await Promise.all([
      svc.services.sandboxes.update(svc.services, "box", { image: "a" }),
      svc.services.sandboxes.update(svc.services, "box", { setup: ["b"] }),
    ]);
    expect([a.version, b.version].sort()).toEqual([2, 3]);
    expect(await svc.services.sandboxes.get(svc.services, "box")).toMatchObject({ version: 3, image: "a", setup: ["b"] });
  });

  it("clones its repos, or when it has none its live spaces' repos, each once", async () => {
    const { svc } = await open();
    const tasker = withRepos(svc.services);
    const s = await svc.services.sandboxes.create(tasker, { name: "box", spaces: ["WEB", "APP", "DOC"] });
    expect(s.spaces.map((x) => [x.key, x.repo, x.archived])).toEqual([["WEB", "acme/site", false], ["APP", "acme/site", false], ["DOC", "acme/docs", true]]);
    expect(s.clone).toEqual(["acme/site"]);
    const set = await svc.services.sandboxes.update(tasker, "box", { repos: ["acme/tools", "acme/tools", "acme/site"] });
    expect(set).toMatchObject({ repos: ["acme/tools", "acme/site"], clone: ["acme/tools", "acme/site"] });
  });

  it("holds the scaffold repo's own sandbox (sandbox/definition.json)", async () => {
    const { svc } = await open();
    const file = JSON.parse(readFileSync(new URL("../../../sandbox/definition.json", import.meta.url), "utf8"));
    const parsed = z.object(createSandboxShape).strict().parse(file);
    const s = await svc.services.sandboxes.create(svc.services, parsed);
    expect(s).toMatchObject({ name: "scaffold", version: 1, clone: ["iontechnian/scaffold"], image: "node:26-bookworm" });
    expect(s.secrets).toEqual(["GH_TOKEN", "SANDBOX_TASKER_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]);
    expect(s.allowlist).toContain("registry.npmjs.org");
    expect(s.runner_settings).toEqual(SANDBOX_SETTING_DEFAULTS);
  });
});

describe("a runner's sandbox version", () => {
  it("is reported on registering, logged when it changes, and needs a sandbox", async () => {
    const { svc, member } = await open();
    const r = await member.services.runners.register({ name: "sandbox-1", version: "1", sandbox: "scaffold", sandbox_version: 3 });
    expect(r).toMatchObject({ sandbox: "scaffold", sandbox_version: 3 });
    expect((await member.services.runners.register({ name: "sandbox-1", version: "1", sandbox: "scaffold", sandbox_version: 4 })).sandbox_version).toBe(4);
    expect((await member.services.runners.register({ name: "sandbox-1", version: "1", sandbox: "scaffold" })).sandbox_version).toBeNull();
    expect(await summaries(svc, "runner://sandbox-1")).toEqual([
      "sandbox-bot registered runner sandbox-1 (version 1, sandbox scaffold version 3)",
      "sandbox-bot registered runner sandbox-1 again (sandbox_version 3 -> 4)",
      "sandbox-bot registered runner sandbox-1 again (sandbox_version 4 -> none)",
    ]);
    await expect(member.services.runners.register({ name: "sandbox-2", version: "1", sandbox_version: 1 })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
