// TASKER-11 (decisions.md D48): roles on tokens. A member token can do everything except the
// admin-only operations and acting as another user's agent persona; admin tokens and handles opened
// directly (the CLI, SCAFFOLD_AUTH=none) behave as before; tokens issued before roles are admins.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, migrateToLatest, platformMigrations, resolveDatabaseUrl } from "@scaffold/platform-core";
import { TaskerError, TaskerService } from "../src/index.js";
import { migrations as taskerMigrations } from "../src/db/migrations/index.js";
import { freshDatabase, sharedTestDatabase } from "./db.js";

let root: TaskerService;
let bob: TaskerService; // member, human
let carol: TaskerService; // admin, human
let dave: TaskerService; // member, human
let dropDb: () => Promise<void>;

const login = async (actor: string, role?: "admin" | "member", kind: "human" | "agent" = "human") => {
  const t = await root.services.tokens.createToken({ actor, kind, role });
  return (await root.authenticate(t.token))!;
};

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  root = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "admin", kind: "human" } });
  await root.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await root.services.statuses.createStatus({ space: "WEB", name: "Blocked", category: "in_progress" });
  await root.services.fields.createField({ space: "WEB", name: "Effort", type: "number" });
  await root.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login page" }] });
  bob = await login("bob");
  carol = await login("carol", "admin");
  dave = await login("dave", "member");
});

afterEach(async () => {
  await root?.close();
  await dropDb?.();
});

const errorOf = async (p: Promise<unknown>): Promise<TaskerError> => {
  try {
    await p;
  } catch (e) {
    return e as TaskerError;
  }
  throw new Error("expected the call to fail");
};

const expectForbidden = async (p: Promise<unknown>) => {
  const err = await errorOf(p);
  expect(err).toBeInstanceOf(TaskerError);
  expect(err.code).toBe("FORBIDDEN");
  expect(err.hint).toMatch(/admin/);
  return err;
};

const prompt = { name: "triage_bug", arguments: [{ name: "task", required: true }], body: "Triage {{task}}." };

/** Every admin-only operation, as a call on one handle. */
const gated: Record<string, (s: TaskerService) => Promise<unknown>> = {
  "token create": (s) => s.services.tokens.createToken({ actor: "eve" }),
  "token list": (s) => s.services.tokens.listTokens(),
  "token revoke": (s) => s.services.tokens.revokeTokens({ actor: "dave" }),
  "playbook set": (s) => s.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Check the tests." }),
  "playbook reset": async (s) => {
    await root.services.playbooks.setPlaybook({ name: "review", body: "Instance text." });
    return s.services.playbooks.resetPlaybook({ name: "review" });
  },
  "space archive": (s) => s.services.spaces.updateSpace({ space: "WEB", archived: true }),
  "space unarchive": async (s) => {
    await root.services.spaces.updateSpace({ space: "WEB", archived: true });
    return s.services.spaces.updateSpace({ space: "WEB", archived: false });
  },
  "status delete": (s) => s.services.statuses.deleteStatus({ space: "WEB", status: "Blocked" }),
  "field archive": (s) => s.services.fields.updateField({ space: "WEB", field: "Effort", archived: true }),
  "field unarchive": async (s) => {
    await root.services.fields.updateField({ space: "WEB", field: "Effort", archived: true });
    return s.services.fields.updateField({ space: "WEB", field: "Effort", archived: false });
  },
  "process setting (instance)": (s) => s.services.processSettings.setProcessSetting({ name: "evidence_required_for_review", value: true }),
  "process setting (space)": (s) => s.services.processSettings.setProcessSetting({ name: "evidence_required_for_review", value: true, space: "WEB" }),
  "custom prompt set": (s) => s.services.customPrompts.setPrompt(prompt),
  "custom prompt delete": async (s) => {
    await root.services.customPrompts.setPrompt(prompt);
    return s.services.customPrompts.deletePrompt("triage_bug");
  },
};

describe("admin-only operations", () => {
  for (const [what, call] of Object.entries(gated)) {
    it(`${what}: FORBIDDEN for a member, allowed for an admin token`, async () => {
      await expectForbidden(call(bob));
      await call(carol);
    });
  }

  it("names the operation, the caller and the CLI command", async () => {
    const err = await expectForbidden(bob.services.playbooks.setPlaybook({ name: "review", body: "x" }));
    expect(err.message).toContain("bob is a member");
    expect(err.hint).toContain("scaffold-admin playbook set");
  });

  it("writes nothing when it refuses", async () => {
    await expectForbidden(bob.services.spaces.updateSpace({ space: "WEB", name: "Site", archived: true }));
    const space = await root.services.spaces.getSpace("WEB");
    expect(space.name).toBe("Website");
    expect(space.archived).toBeUndefined();
  });

  it("lets a member do everything else", async () => {
    const space = await bob.services.spaces.createSpace({ name: "Docs", key: "DOC" });
    expect(space.key).toBe("DOC");
    await bob.services.spaces.updateSpace({ space: "WEB", name: "Web site", description: "The site" });
    await bob.services.statuses.createStatus({ space: "WEB", name: "QA", category: "review" });
    await bob.services.statuses.updateStatus({ space: "WEB", status: "QA", name: "Testing" });
    await bob.services.fields.createField({ space: "WEB", name: "Area", type: "text" });
    await bob.services.fields.updateField({ space: "WEB", field: "Effort", name: "Points" });
    const [task] = (await bob.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Signup" }] })).created;
    await bob.services.taskWrites.updateTask({ task: task!.ref, status: "in_progress" });
    await bob.services.comments.addComment({ task: task!.ref, body: "Started." });
    await bob.services.claims.claimTask({ task: "WEB-1" });
    expect((await bob.services.playbooks.getPlaybook("review")).source).toBe("builtin");
    expect((await bob.services.processSettings.getProcessSettings({ space: "WEB" })).space).toBe("WEB");
    expect(await bob.services.customPrompts.listPrompts()).toEqual([]);
    expect((await bob.services.overview.getOverview()).you).toMatchObject({ id: "bob", role: "member" });
  });

  it("handles opened directly (CLI, SCAFFOLD_AUTH=none) and their `as` are admins", async () => {
    expect(root.role).toBe("admin");
    const other = await root.as({ id: "elly", kind: "human" });
    expect(other.role).toBe("admin");
    expect((await other.services.overview.getOverview()).you).toMatchObject({ id: "elly", role: "admin" });
    await other.services.statuses.deleteStatus({ space: "WEB", status: "Blocked" });
  });

  it("issues member tokens by default and shows each token's role", async () => {
    expect(bob.role).toBe("member");
    expect(carol.role).toBe("admin");
    const roles = Object.fromEntries((await root.services.tokens.listTokens()).map((t) => [t.actor, t.role]));
    expect(roles).toEqual({ bob: "member", carol: "admin", dave: "member" });
  });

  it("keeps the caller's role when acting as a persona", async () => {
    await root.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true });
    const asHelper = await bob.actingAs("helper");
    expect(asHelper.role).toBe("member");
    const err = await expectForbidden(asHelper.services.statuses.deleteStatus({ space: "WEB", status: "Blocked" }));
    expect(err.message).toContain("bob (acting as helper)");
    expect((await carol.actingAs("helper")).role).toBe("admin");
  });
});

describe("persona ownership", () => {
  it("records a human caller as the owner of a persona it registers", async () => {
    const p = await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    expect(p.owner).toBe("bob");
    expect((await root.services.actors.listActors()).find((a) => a.id === "bob-bot")?.owner).toBe("bob");
  });

  it("lets members act only as shared personas and their own; admins as any", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await root.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true });

    expect((await bob.actingAs("bob-bot")).actor.id).toBe("bob-bot");
    expect((await dave.actingAs("helper")).actor.id).toBe("helper");
    const err = await expectForbidden(dave.actingAs("bob-bot"));
    expect(err.message).toContain("belongs to bob");
    expect(err.hint).toContain("helper");
    expect(err.hint).not.toContain("bob-bot");
    expect((await carol.actingAs("bob-bot")).via).toBe("carol");
    expect((await root.actingAs("bob-bot")).via).toBe("admin");
  });

  it("checks the real caller when a persona handle acts as another persona", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await root.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true });
    const viaHelper = await bob.actingAs("helper");
    expect((await viaHelper.actingAs("bob-bot")).via).toBe("bob");
    await expectForbidden((await dave.actingAs("helper")).actingAs("bob-bot"));
  });

  it("keeps personas registered by agents, or as shared, ownerless and usable by everyone", async () => {
    const ci = await login("ci-bot", "member", "agent");
    expect((await ci.services.actors.registerAgent({ id: "builder", display_name: "Builder" })).owner).toBeNull();
    expect((await dave.actingAs("builder")).actor.id).toBe("builder");
    expect((await bob.services.actors.registerAgent({ id: "planner", display_name: "Planner" }, { shared: true })).owner).toBeNull();
    expect((await dave.actingAs("planner")).actor.id).toBe("planner");
  });

  it("lets only the owner or an admin change an owned persona, and never changes its owner", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await expectForbidden(dave.services.actors.registerAgent({ id: "bob-bot", display_name: "Dave's now" }));
    expect((await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's helper" })).owner).toBe("bob");
    expect((await carol.services.actors.registerAgent({ id: "bob-bot", display_name: "Renamed" })).owner).toBe("bob");
    await root.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true });
    expect((await dave.services.actors.registerAgent({ id: "helper", display_name: "Helper 2" })).owner).toBeNull();
  });
});

describe("migrating a database with tokens issued before roles", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()!();
  });

  it("makes every existing token an admin's", async () => {
    const before = await migratedWithoutRoles();
    cleanups.push(before.drop);
    const svc = await TaskerService.open({ databaseUrl: before.url, actor: { id: "admin", kind: "human" } });
    cleanups.push(() => svc.close());
    expect(await svc.services.tokens.listTokens()).toEqual([expect.objectContaining({ actor: "old", role: "admin" })]);
    const caller = await svc.authenticate(SECRET);
    expect(caller?.role).toBe("admin");
    await caller!.services.spaces.createSpace({ name: "Old", key: "OLD" });
    await caller!.services.spaces.updateSpace({ space: "OLD", archived: true });
    expect((await svc.services.actors.listActors()).find((a) => a.id === "old")?.owner).toBeNull();
  });
});

const SECRET = "scf_old-token-secret";
const hashToken = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** A database migrated without platform/0002_roles, holding one token as the code before roles stored it. */
async function migratedWithoutRoles(): Promise<{ url: string; drop: () => Promise<void> }> {
  const shared = await sharedTestDatabase();
  const db = await createDatabase<any>(resolveDatabaseUrl(shared.url));
  try {
    const { "platform/0002_roles": _roles, ...before } = platformMigrations;
    await migrateToLatest(db, [
      { name: "platform", migrations: before },
      { name: "tasker", migrations: taskerMigrations },
    ]);
    const ts = new Date().toISOString();
    await db.insertInto("actors").values({ id: "old", kind: "human", display_name: null, description: null, created_at: ts, last_seen_at: null }).execute();
    await db
      .insertInto("api_tokens")
      .values({ id: "tok_old", actor_id: "old", label: null, token_hash: hashToken(SECRET), created_at: ts, last_used_at: null, revoked_at: null })
      .execute();
  } finally {
    await db.destroy();
  }
  return shared;
}
