// TASKER-11 (decisions.md D48): roles on tokens. A member token can do everything except the
// admin-only operations and acting as another user's agent persona; admin tokens and handles opened
// directly (the server's host commands, tests) behave as before; tokens issued before roles are admins.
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

const login = async (actor: string, role?: "admin" | "member", kind: "human" | "agent" = "human", owner?: string) => {
  const t = await root.services.tokens.createToken({ actor, kind, role, owner });
  return (await root.authenticate(t.token))!;
};

/** An agent token created for Bob (`scaffold token create bob-claude --issue --agent --for bob`). */
const bobsAgent = () => login("bob-claude", "member", "agent", "bob");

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
    expect(err.hint).toContain("scaffold playbook set");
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

  it("handles opened directly (host commands such as `scaffold server init`) and their `as` are admins", async () => {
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

  it("keeps personas registered as shared ownerless and usable by everyone", async () => {
    expect((await bob.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true })).owner).toBeNull();
    expect((await dave.actingAs("helper")).actor.id).toBe("helper");
  });

  // Review finding 1: whoever registers a built-in prompt's persona first must not own it.
  it("never gives the built-in prompts' personas an owner, whoever registers them first", async () => {
    const p = await bob.services.actors.registerAgent({ id: "reviewer", display_name: "Bob's reviewer" });
    expect(p.owner).toBeNull();
    expect((await dave.actingAs("reviewer")).actor.id).toBe("reviewer");
    expect((await dave.services.actors.registerAgent({ id: "Planner", display_name: "Planner" })).owner).toBeNull();
    expect((await bob.actingAs("planner")).actor.id).toBe("planner");
  });

  it("treats a built-in persona as shared even if an older row recorded an owner", async () => {
    await root.services.actors.registerAgent({ id: "reviewer", display_name: "Reviewer" });
    await root.db.updateTable("actors").set({ owner_id: "bob" }).where("id", "=", "reviewer").execute();
    expect((await dave.actingAs("reviewer")).actor.id).toBe("reviewer");
    await dave.services.actors.registerAgent({ id: "reviewer", display_name: "Reviewer" });
  });

  // Review finding 2: a persona belongs to the connection that registered it, agents included.
  it("gives a persona registered from an agent token to that agent, which can then act as it", async () => {
    const bobClaude = await login("bob-claude", "member", "agent");
    const p = await bobClaude.services.actors.registerAgent({ id: "bob-tester", display_name: "Bob's tester" });
    expect(p.owner).toBe("bob-claude");
    expect((await bobClaude.actingAs("bob-tester")).via).toBe("bob-claude");
    await expectForbidden(dave.actingAs("bob-tester"));
    await expectForbidden(dave.services.actors.registerAgent({ id: "bob-tester", display_name: "Mine now" }));
    // An agent token not created for a human keeps its personas apart from that human's
    // (TASKER-46 links them with `--for`; see "agent tokens working for a human").
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await expectForbidden(bobClaude.actingAs("bob-bot"));
  });

  it("records the real connection as owner when a persona handle registers one", async () => {
    await root.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true });
    const asHelper = await bob.actingAs("helper");
    expect((await asHelper.services.actors.registerAgent({ id: "bob-scout", display_name: "Scout" })).owner).toBe("bob");
  });

  // Review finding 3: converting a never-seen human row gives the persona an owner too.
  it("sets the owner when it turns a never-seen human into a persona", async () => {
    await root.services.taskWrites.updateTask({ task: "WEB-1", assignees: ["eve"] });
    expect((await root.services.actors.listActors()).find((a) => a.id === "eve")?.kind).toBe("human");
    const p = await bob.services.actors.registerAgent({ id: "eve", display_name: "Eve bot" });
    expect(p).toMatchObject({ kind: "agent", owner: "bob" });
    await expectForbidden(dave.actingAs("eve"));
  });

  // Review finding 4: a human who has a token but hasn't signed in yet can't be taken over by a member.
  it("lets only admins turn a human with an access token into a persona", async () => {
    await root.services.tokens.createToken({ actor: "frank", kind: "human" });
    const err = await expectForbidden(dave.services.actors.registerAgent({ id: "frank", display_name: "Frank bot" }));
    expect(err.message).toContain("access token");
    expect((await root.services.actors.listActors()).find((a) => a.id === "frank")?.kind).toBe("human");
    // It holds a token, so it gets no owner: it would otherwise work for carol without --for (TASKER-46).
    expect((await carol.services.actors.registerAgent({ id: "frank", display_name: "Frank bot" })).owner).toBeNull();
  });

  // Review finding 6: the activity entry names the owner.
  it("records the owner in the registration's activity entry", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await bob.services.actors.registerAgent({ id: "reviewer", display_name: "Reviewer" });
    const entries = (await root.services.activity.getActivity({ limit: 10 })).entries.filter((e) => e.action === "agent_registered");
    const summaries = entries.map((e) => e.summary);
    expect(summaries).toContainEqual(expect.stringContaining("(bob-bot), owned by bob"));
    expect(summaries).toContainEqual(expect.stringContaining("(reviewer), shared"));
    expect(entries.find((e) => e.summary.includes("bob-bot"))?.changes).toEqual({ owner: [null, "bob"] });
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

// TASKER-46 (decisions.md D48 (5)): an agent token created `--for` a human shares that human's personas.
describe("agent tokens working for a human", () => {
  it("records the human on the agent, in the token list and in the activity entry", async () => {
    const t = await root.services.tokens.createToken({ actor: "bob-claude", kind: "agent", owner: "bob", label: "laptop" });
    expect(t).toMatchObject({ actor: "bob-claude", actor_kind: "agent", role: "member", owner: "bob" });
    expect((await root.services.tokens.listTokens()).find((x) => x.id === t.id)?.owner).toBe("bob");
    expect((await root.services.tokens.listTokens()).find((x) => x.actor === "bob")?.owner).toBeNull();
    expect((await root.services.actors.listActors()).find((a) => a.id === "bob-claude")?.owner).toBe("bob");
    const entry = (await root.services.activity.getActivity({ limit: 10 })).entries.find((e) => e.action === "token_created" && e.summary.includes("laptop"));
    expect(entry?.summary).toContain("an agent working for bob");
    expect(entry?.changes).toEqual({ owner: [null, "bob"] });
  });

  it("lets the agent act as and update the personas its human registered, and the human those it registered", async () => {
    const bobClaude = await bobsAgent();
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    const tester = await bobClaude.services.actors.registerAgent({ id: "bob-tester", display_name: "Bob's tester" });
    expect(tester.owner).toBe("bob");

    expect((await bobClaude.actingAs("bob-bot")).via).toBe("bob-claude");
    expect((await bobClaude.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot 2" })).owner).toBe("bob");
    expect((await bob.actingAs("bob-tester")).via).toBe("bob");
    expect((await bob.services.actors.registerAgent({ id: "bob-tester", display_name: "Tester 2" })).owner).toBe("bob");
    // Through a persona handle too: the real caller counts.
    expect((await (await bobClaude.actingAs("bob-tester")).actingAs("bob-bot")).via).toBe("bob-claude");
    // Bob can act as his agent itself.
    expect((await bob.actingAs("bob-claude")).actor.id).toBe("bob-claude");
  });

  it("keeps another member and that member's agent out", async () => {
    await bobsAgent();
    const daveClaude = await login("dave-claude", "member", "agent", "dave");
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    for (const other of [dave, daveClaude]) {
      const err = await expectForbidden(other.actingAs("bob-bot"));
      expect(err.message).toContain("belongs to bob");
      await expectForbidden(other.actingAs("bob-claude"));
      await expectForbidden(other.services.actors.registerAgent({ id: "bob-bot", display_name: "Mine now" }));
    }
    // The hint lists the personas the caller's human may use.
    await dave.services.actors.registerAgent({ id: "dave-bot", display_name: "Dave's bot" });
    const err = await expectForbidden(daveClaude.actingAs("bob-bot"));
    expect(err.hint).toContain("dave-bot");
    expect(err.hint).not.toContain("bob-bot");
  });

  it("shares the personas an agent registered before it was linked to its human", async () => {
    const before = await login("bob-claude", "member", "agent");
    expect((await before.services.actors.registerAgent({ id: "bob-old", display_name: "Old" })).owner).toBe("bob-claude");
    await expectForbidden(bob.actingAs("bob-old"));
    const linked = await bobsAgent();
    expect((await bob.actingAs("bob-old")).via).toBe("bob");
    expect((await linked.actingAs("bob-old")).via).toBe("bob-claude");
    // Every token of that agent now works for Bob, the older one included.
    expect((await before.actingAs("bob-old")).via).toBe("bob-claude");
    await expectForbidden(dave.actingAs("bob-old"));
  });

  it("shows the human in get_overview", async () => {
    const bobClaude = await bobsAgent();
    expect((await bobClaude.getOverview()).you).toMatchObject({ id: "bob-claude", works_for: "bob" });
    expect((await bob.getOverview()).you.works_for).toBeUndefined();
    expect((await bob.getOverview()).actors.find((a) => a.id === "bob-claude")?.owner).toBe("bob");
  });

  it("refuses a human that isn't one, a non-agent token, and an agent that works for someone else", async () => {
    const code = async (p: Promise<unknown>) => (await errorOf(p)).code;
    expect(await code(root.services.tokens.createToken({ actor: "bob-laptop", kind: "human", owner: "bob" }))).toBe("VALIDATION");
    expect(await code(root.services.tokens.createToken({ actor: "x-claude", kind: "agent", owner: "nobody" }))).toBe("NOT_FOUND");
    await bobsAgent();
    expect(await code(root.services.tokens.createToken({ actor: "x-claude", kind: "agent", owner: "bob-claude" }))).toBe("VALIDATION");
    expect(await code(root.services.tokens.createToken({ actor: "bob", kind: "agent", owner: "bob" }))).toBe("VALIDATION");
    const err = await errorOf(root.services.tokens.createToken({ actor: "bob-claude", kind: "agent", owner: "dave" }));
    expect(err.code).toBe("CONFLICT");
    expect(err.hint).toContain("dave-claude");
    // Another token for the same agent without --for keeps its human.
    expect((await root.services.tokens.createToken({ actor: "bob-claude", kind: "agent" })).owner).toBe("bob");
    expect((await root.services.tokens.createToken({ actor: "bob-claude", kind: "agent", owner: "bob" })).owner).toBe("bob");
    expect((await root.services.actors.listActors()).find((a) => a.id === "bob-claude")?.owner).toBe("bob");
  });
});

// Review of TASKER-46 (decisions.md D48 (5) and (6)): who can claim an agent's link to a human.
describe("linking an agent to a human safely", () => {
  const code = async (p: Promise<unknown>) => (await errorOf(p)).code;
  const ownerOf = async (id: string) => (await root.services.actors.listActors()).find((a) => a.id === id)?.owner;

  it("needs --for to issue a token for a persona someone registered, so the registrant can't claim it", async () => {
    await login("eve");
    await dave.services.actors.registerAgent({ id: "eve-claude", display_name: "Eve's Claude?" });
    const err = await errorOf(root.services.tokens.createToken({ actor: "eve-claude", kind: "agent" }));
    expect(err.code).toBe("CONFLICT");
    expect(err.message).toContain("belongs to dave");
    expect(err.hint).toContain("--for dave");
    // Eve's token can't be issued under that id either: it already works for Dave.
    expect(await code(root.services.tokens.createToken({ actor: "eve-claude", kind: "agent", owner: "eve" }))).toBe("CONFLICT");
    expect(await code(root.services.tokens.createAgentToken({ agent: "eve-claude" }))).toBe("FORBIDDEN");
    expect((await root.services.tokens.listTokens()).some((t) => t.actor === "eve-claude")).toBe(false);
    expect(await ownerOf("eve-claude")).toBe("dave");
    // Confirmed for its registrant, it works.
    expect((await root.services.tokens.createToken({ actor: "eve-claude", kind: "agent", owner: "dave" })).owner).toBe("dave");
  });

  it("resolves a persona's human through every agent in between, and compares humans when linking", async () => {
    const before = await login("bob-claude", "member", "agent");
    await before.services.actors.registerAgent({ id: "bob-helper", display_name: "Helper" });
    await before.services.actors.registerAgent({ id: "bob-old", display_name: "Old" });
    // Not linked yet: no --for to confirm, since bob-claude isn't a human.
    const err = await errorOf(root.services.tokens.createToken({ actor: "bob-helper", kind: "agent" }));
    expect(err.code).toBe("CONFLICT");
    expect(err.hint).not.toContain("--for");
    await bobsAgent();
    // bob-helper is bob-claude's, which works for Bob, so a token for it can work for Bob.
    expect((await root.services.tokens.createToken({ actor: "bob-helper", kind: "agent", owner: "bob" })).owner).toBe("bob");
    expect(await code(root.services.tokens.createToken({ actor: "bob-helper", kind: "agent", owner: "dave" }))).toBe("CONFLICT");
    // A chain of agents (an older row): deep -> bob-old -> bob-claude -> bob.
    await root.services.actors.registerAgent({ id: "deep", display_name: "Deep" });
    await root.db.updateTable("actors").set({ owner_id: "bob-old" }).where("id", "=", "deep").execute();
    expect((await bob.actingAs("deep")).via).toBe("bob");
    expect((await bob.services.actors.registerAgent({ id: "deep", display_name: "Deeper" })).owner).toBe("bob-old");
    await expectForbidden(dave.actingAs("deep"));
  });

  it("names only a human as works_for", async () => {
    await root.services.tokens.createToken({ actor: "zed" });
    const zedsAgent = await login("zed-claude", "member", "agent", "zed");
    expect((await zedsAgent.getOverview()).you.works_for).toBe("zed");
    // An admin turns zed, who has never signed in, into an agent persona.
    await root.services.actors.registerAgent({ id: "zed", display_name: "Zed bot" });
    expect((await zedsAgent.getOverview()).you.works_for).toBeUndefined();
  });

  it("treats shared personas as unowned when issuing tokens, whatever an older row recorded", async () => {
    await root.services.actors.registerAgent({ id: "reviewer", display_name: "Reviewer" });
    await root.db.updateTable("actors").set({ owner_id: "bob" }).where("id", "=", "reviewer").execute();
    expect(await code(bob.services.tokens.createAgentToken({ agent: "reviewer" }))).toBe("FORBIDDEN");
    expect(await code(root.services.tokens.createToken({ actor: "reviewer", kind: "agent", owner: "bob" }))).toBe("CONFLICT");
    const t = await root.services.tokens.createToken({ actor: "reviewer", kind: "agent", label: "shared-reviewer" });
    expect(t.owner).toBeNull();
    expect(await ownerOf("reviewer")).toBeNull();
    // The stale owner was cleared, and the activity entry says so.
    const entry = (await root.services.activity.getActivity({ limit: 10 })).entries.find((e) => e.summary.includes("shared-reviewer"));
    expect(entry?.changes).toEqual({ owner: ["bob", null] });
    expect((await (await root.authenticate(t.token))!.getOverview()).you.works_for).toBeUndefined();
    // Anyone may still act as it.
    expect((await dave.actingAs("reviewer")).actor.id).toBe("reviewer");
  });

  it("logs a cleared owner when an agent's id is issued a human's token", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await root.services.tokens.createToken({ actor: "bob-bot", kind: "human", label: "now-human" });
    const entry = (await root.services.activity.getActivity({ limit: 10 })).entries.find((e) => e.summary.includes("now-human"));
    expect(entry?.changes).toEqual({ owner: ["bob", null] });
    expect(await ownerOf("bob-bot")).toBeNull();
  });

  it("lets only an unowned agent with a token, and admins, act as it or re-register it", async () => {
    const ciBot = await login("ci-bot", "member", "agent");
    const err = await expectForbidden(dave.actingAs("ci-bot"));
    expect(err.message).toContain("belongs to ci-bot");
    await expectForbidden(dave.services.actors.registerAgent({ id: "ci-bot", display_name: "Mine now" }));
    await expectForbidden((await bobsAgent()).actingAs("ci-bot"));
    expect((await carol.actingAs("ci-bot")).actor.id).toBe("ci-bot");
    // ci-bot keeps its own personas and may update itself.
    await ciBot.services.actors.registerAgent({ id: "ci-helper", display_name: "CI helper" });
    expect((await ciBot.actingAs("ci-helper")).via).toBe("ci-bot");
    expect((await ciBot.services.actors.registerAgent({ id: "ci-bot", display_name: "CI" })).display_name).toBe("CI");
    await expectForbidden(dave.actingAs("ci-helper"));
    // Revoking its tokens doesn't hand it to everyone.
    await root.services.tokens.revokeTokens({ actor: "ci-bot" });
    await expectForbidden(dave.actingAs("ci-bot"));
  });

  it("gives no owner to a human with a token that an admin turns into a persona", async () => {
    await root.services.tokens.createToken({ actor: "yan" });
    await carol.services.actors.registerAgent({ id: "yan", display_name: "Yan bot" });
    expect(await ownerOf("yan")).toBeNull();
    await expectForbidden(dave.actingAs("yan"));
    expect((await carol.actingAs("yan")).actor.id).toBe("yan");
  });
});

// The service method TASKER-7's token management will expose: a human creates an agent token for themselves.
describe("createAgentToken", () => {
  it("lets a member create a member agent token that works for them", async () => {
    const t = await bob.services.tokens.createAgentToken({ agent: "bob-laptop", display_name: "Bob's laptop" });
    expect(t).toMatchObject({ actor: "bob-laptop", actor_kind: "agent", role: "member", owner: "bob" });
    const agent = (await root.authenticate(t.token))!;
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    expect((await agent.actingAs("bob-bot")).via).toBe("bob-laptop");
    expect((await agent.getOverview()).you).toMatchObject({ role: "member", works_for: "bob" });
  });

  it("reuses only an agent that already works for the caller", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    expect((await bob.services.tokens.createAgentToken({ agent: "bob-bot" })).owner).toBe("bob");
    const err = await expectForbidden(dave.services.tokens.createAgentToken({ agent: "bob-bot" }));
    expect(err.hint).toContain("dave-claude");
    await root.services.taskWrites.updateTask({ task: "WEB-1", assignees: ["eve"] });
    await expectForbidden(dave.services.tokens.createAgentToken({ agent: "eve" }));
    await expectForbidden(dave.services.tokens.createAgentToken({ agent: "bob" }));
    await root.services.actors.registerAgent({ id: "helper", display_name: "Helper" }, { shared: true });
    await expectForbidden(dave.services.tokens.createAgentToken({ agent: "helper" }));
    expect((await root.services.actors.listActors()).find((a) => a.id === "helper")?.owner).toBeNull();
  });

  it("needs an admin for an admin token", async () => {
    await expectForbidden(bob.services.tokens.createAgentToken({ agent: "bob-ci", role: "admin" }));
    expect((await carol.services.tokens.createAgentToken({ agent: "carol-ci", role: "admin" })).role).toBe("admin");
  });

  it("is only for a human on their own connection", async () => {
    const bobClaude = await bobsAgent();
    await expectForbidden(bobClaude.services.tokens.createAgentToken({ agent: "bob-two" }));
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    await expectForbidden((await bob.actingAs("bob-bot")).services.tokens.createAgentToken({ agent: "bob-two" }));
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
    const { "platform/0002_roles": _roles, "platform/0003_unlink_token_agents": _unlink, ...before } = platformMigrations;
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

describe("migrating a database with agent tokens issued before TASKER-46", () => {
  it("clears the unconfirmed owner of an agent holding a token, and keeps personas' owners", async () => {
    const shared = await sharedTestDatabase();
    try {
      const db = await createDatabase<any>(resolveDatabaseUrl(shared.url));
      try {
        const { "platform/0003_unlink_token_agents": _unlink, ...before } = platformMigrations;
        await migrateToLatest(db, [
          { name: "platform", migrations: before },
          { name: "tasker", migrations: taskerMigrations },
        ]);
        const ts = new Date().toISOString();
        const actor = (id: string, kind: string, owner_id: string | null) => ({ id, kind, display_name: null, description: null, created_at: ts, last_seen_at: null, owner_id });
        // dave registered eve-claude as a persona, then an admin issued Eve's token under that id.
        await db.insertInto("actors").values([actor("dave", "human", null), actor("eve-claude", "agent", "dave"), actor("dave-bot", "agent", "dave")]).execute();
        await db
          .insertInto("api_tokens")
          .values({ id: "tok_eve", actor_id: "eve-claude", label: null, token_hash: hashToken(SECRET), created_at: ts, last_used_at: null, revoked_at: null, role: "member" })
          .execute();
      } finally {
        await db.destroy();
      }
      const svc = await TaskerService.open({ databaseUrl: shared.url, actor: { id: "admin", kind: "human" } });
      try {
        const owners = Object.fromEntries((await svc.services.actors.listActors()).map((a) => [a.id, a.owner]));
        expect(owners).toMatchObject({ "eve-claude": null, "dave-bot": "dave" });
        expect((await (await svc.authenticate(SECRET))!.getOverview()).you.works_for).toBeUndefined();
      } finally {
        await svc.close();
      }
    } finally {
      await shared.drop();
    }
  });
});
