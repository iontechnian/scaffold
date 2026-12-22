// `scaffold token list | create | revoke` over /api/tokens (decisions.md D50).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
let root: NodeJS.ProcessEnv;
let mia: NodeJS.ProcessEnv;
beforeEach(async () => {
  h = await harness();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
  mia = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken };
});
afterEach(async () => {
  await h.close();
});

describe("scaffold token", () => {
  it("creates an agent token that works for you, shown once, and lists it", async () => {
    const created = await h.run(["token", "create", "mia-claude", "--label", "laptop"], { env: mia });
    expect(created.code).toBe(0);
    const secret = created.out.match(/^ {2}(scf_\S+)$/m)?.[1];
    expect(secret).toBeTruthy();
    expect(created.out).toContain("Token for mia-claude (agent, member, works for mia)");
    expect((await h.svc.authenticate(secret!))!.actor.id).toBe("mia-claude");

    const list = await h.run(["token", "list"], { env: mia });
    const lines = list.out.split("\n");
    expect(lines[0]).toMatch(/^id\s+actor\s+kind\s+role\s+works_for\s+label\s+created\s+last_used\s+revoked$/);
    expect(lines.slice(1).map((l) => l.split(/\s+/).slice(1, 3))).toEqual([
      ["mia-claude", "agent"],
      ["mia", "human"],
    ]);

    const json = await h.run(["token", "list", "--json"], { env: mia });
    expect(JSON.parse(json.out).map((t: { actor: string }) => t.actor)).toEqual(["mia-claude", "mia"]);
  });

  it("issues a token for anyone with --issue (admins), and refuses a member with the server's hint", async () => {
    const issued = await h.run(["token", "create", "bob", "--issue", "--role", "admin", "--json"], { env: root });
    expect(issued.code).toBe(0);
    const dto = JSON.parse(issued.out);
    expect(dto).toMatchObject({ actor: "bob", actor_kind: "human", role: "admin" });
    expect((await h.svc.authenticate(dto.token))!.actor.id).toBe("bob");

    const agent = await h.run(["token", "create", "bob-bot", "--issue", "--agent", "--for", "bob"], { env: root });
    expect(agent.out).toContain("Token for bob-bot (agent, member, works for bob)");

    const refused = await h.run(["token", "create", "eve", "--issue"], { env: mia });
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/^FORBIDDEN: .+ needs an admin; mia is a member\.\n {2}\S/);
    expect((await h.run(["token", "create", "x", "--for", "bob"], { env: root })).err).toContain("--agent and --for go with --issue");
  });

  it("revokes a token, and everyone's list is for admins", async () => {
    const id = JSON.parse((await h.run(["token", "create", "mia-claude", "--json"], { env: mia })).out).id;
    const revoked = await h.run(["token", "revoke", id], { env: mia });
    expect(revoked.out).toBe(`Revoked ${id}, mia-claude's token.`);
    expect((await h.run(["token", "list"], { env: mia })).out).not.toContain(id);
    expect((await h.run(["token", "list", "--revoked"], { env: mia })).out).toContain(id);
    expect((await h.run(["token", "revoke", id], { env: mia })).err).toMatch(/^CONFLICT: /);

    expect((await h.run(["token", "list", "--all"], { env: mia })).err).toMatch(/^FORBIDDEN: /);
    const all = JSON.parse((await h.run(["token", "list", "--all", "--json"], { env: root })).out);
    expect(all.map((t: { actor: string }) => t.actor).sort()).toEqual(["mia", "root"]);
  });

  it("refuses an agent's token, as the routes do", async () => {
    const agent = (await h.svc.services.tokens.createToken({ actor: "root-claude", kind: "agent", owner: "root", role: "admin" })).token;
    const res = await h.run(["token", "list"], { env: { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: agent } });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^FORBIDDEN: /);
  });
});
