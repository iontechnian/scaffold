// TASKER-7 (decisions.md D50): TokenAccessService, the signed-in human's token management.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let root: TaskerService;
let bob: TaskerService;
let dropDb: () => Promise<void>;

const login = async (actor: string, kind: "human" | "agent" = "human", owner?: string) =>
  (await root.authenticate((await root.services.tokens.createToken({ actor, kind, owner })).token))!;

const codeOf = (p: Promise<unknown>) => p.then(() => "ok", (e: TaskerError) => e.code);

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  root = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "admin", kind: "human" } });
  bob = await login("bob");
});

afterEach(async () => {
  await root?.close();
  await dropDb?.();
});

describe("TokenAccessService", () => {
  it("lists the caller's tokens and those of agents working for them through a chain, newest first", async () => {
    await login("bob-claude", "agent", "bob");
    // An older row: an agent owned by bob-claude, which works for Bob.
    await root.services.actors.registerAgent({ id: "deep", display_name: "Deep" });
    await root.db.updateTable("actors").set({ owner_id: "bob-claude" }).where("id", "=", "deep").execute();
    await root.services.tokens.createToken({ actor: "deep", kind: "agent", owner: "bob" });
    await root.db.updateTable("actors").set({ owner_id: "bob-claude" }).where("id", "=", "deep").execute();
    await login("dave");
    expect((await bob.services.tokenAccess.listAccessTokens()).map((t) => t.actor)).toEqual(["deep", "bob-claude", "bob"]);
    expect(await codeOf(bob.services.tokenAccess.revokeAccessToken((await root.services.tokens.listTokens()).find((t) => t.actor === "deep")!.id))).toBe("ok");
    expect((await bob.services.tokenAccess.listAccessTokens({ revoked: true })).find((t) => t.actor === "deep")?.revoked_at).not.toBeNull();
  });

  it("refuses agents and humans acting through a persona, before any write", async () => {
    await bob.services.actors.registerAgent({ id: "bob-bot", display_name: "Bob's bot" });
    const asPersona = await bob.actingAs("bob-bot");
    const agent = await login("ci-bot", "agent");
    const id = (await root.services.tokens.listTokens())[0]!.id;
    for (const caller of [asPersona, agent]) {
      expect(await codeOf(caller.services.tokenAccess.listAccessTokens())).toBe("FORBIDDEN");
      expect(await codeOf(caller.services.tokenAccess.createAgentToken({ agent: "x-claude" }))).toBe("FORBIDDEN");
      expect(await codeOf(caller.services.tokenAccess.createCliToken({}))).toBe("FORBIDDEN");
      expect(await codeOf(caller.services.tokenAccess.issueToken({ actor: "x" }))).toBe("FORBIDDEN");
      expect(await codeOf(caller.services.tokenAccess.revokeAccessToken(id))).toBe("FORBIDDEN");
    }
    expect((await root.services.tokens.listTokens()).map((t) => t.actor).sort()).toEqual(["bob", "ci-bot"]);
  });

  it("revokes a token once: of two concurrent revokes one wins, and only it is logged", async () => {
    const revokes = async () => (await root.db.selectFrom("activity").select("id").where("action", "=", "token_revoked").execute()).length;
    const first = (await login("bob-claude", "agent", "bob"), (await bob.services.tokenAccess.listAccessTokens()).find((t) => t.actor === "bob-claude")!.id);
    const codes = await Promise.all([codeOf(bob.services.tokenAccess.revokeAccessToken(first)), codeOf(bob.services.tokenAccess.revokeAccessToken(first))]);
    expect(codes.sort()).toEqual(["CONFLICT", "ok"]);
    expect(await revokes()).toBe(1);

    // The race where both read the token as active: the UPDATE only revokes an active token.
    await login("bob-cursor", "agent", "bob");
    const second = (await bob.services.tokenAccess.listAccessTokens()).find((t) => t.actor === "bob-cursor")!.id;
    const access = bob.services.tokenAccess as unknown as { tokenRows: { get: (db: unknown, id: string) => Promise<{ revoked_at: string | null } | null> } };
    const get = access.tokenRows.get.bind(access.tokenRows);
    access.tokenRows.get = async (db, id) => ({ ...(await get(db, id))!, revoked_at: null });
    expect(await codeOf(bob.services.tokenAccess.revokeAccessToken(second))).toBe("ok");
    expect(await codeOf(bob.services.tokenAccess.revokeAccessToken(second))).toBe("CONFLICT");
    expect(await revokes()).toBe(2);
  });

  it("creates a CLI token for the caller themselves, with their role or a lower one (PLAT-26)", async () => {
    const created = await bob.services.tokenAccess.createCliToken({ label: "laptop" });
    expect(created).toMatchObject({ actor: "bob", actor_kind: "human", role: "member", owner: null, label: "laptop" });
    const signedIn = (await root.authenticate(created.token))!;
    expect([signedIn.actor.id, signedIn.actor.kind, signedIn.role]).toEqual(["bob", "human", "member"]);
    // A member can't raise their own role this way; nothing is written.
    expect(await codeOf(bob.services.tokenAccess.createCliToken({ role: "admin" }))).toBe("FORBIDDEN");
    expect((await bob.services.tokenAccess.listAccessTokens()).map((t) => t.label)).toEqual(["laptop", null]);
    const entries = await root.db.selectFrom("activity").select(["summary"]).where("action", "=", "token_created").where("actor_id", "=", "bob").execute();
    expect(entries.map((e) => e.summary)).toEqual(["bob issued a member access token for bob (laptop)"]);

    // An admin picks admin or member.
    const carol = (await root.authenticate((await root.services.tokens.createToken({ actor: "carol", role: "admin" })).token))!;
    expect((await carol.services.tokenAccess.createCliToken({ role: "admin" })).role).toBe("admin");
    expect((await carol.services.tokenAccess.createCliToken({})).role).toBe("member");
  });

  it("answers an unknown id with NOT_FOUND", async () => {
    expect(await codeOf(bob.services.tokenAccess.revokeAccessToken("tok_nope"))).toBe("NOT_FOUND");
    expect(await codeOf(root.services.tokenAccess.revokeAccessToken("tok_nope"))).toBe("NOT_FOUND");
  });
});
