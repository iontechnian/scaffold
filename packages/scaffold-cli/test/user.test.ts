// `scaffold user list | create | disable | enable | reset-password` over /api/users (PLAT-16, D87 (4)).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
let root: NodeJS.ProcessEnv;
beforeEach(async () => {
  h = await harness();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
});
afterEach(async () => {
  await h.close();
});

const signIn = (username: string, password: string) => h.svc.services.sessions.signIn({ username, password }, { ip: null });

describe("scaffold user", () => {
  it("creates a user with a password read from stdin, never from argv, and lists users", async () => {
    const created = await h.run(["user", "create", "alice", "--name", "Alice", "--role", "admin"], { env: root, secrets: ["alice-password"] });
    expect(created.code).toBe(0);
    expect(created.prompts).toEqual(["New password for alice: "]);
    expect(created.out).toContain("Created an admin user alice (Alice)");
    expect(await signIn("alice", "alice-password")).toBeTruthy();

    const list = await h.run(["user", "list"], { env: root });
    expect(list.out.split("\n").map((l) => l.split(/\s+/)[0])).toEqual(["id", "alice", "mia", "root"]);
    expect(JSON.parse((await h.run(["user", "list", "--json"], { env: root })).out)[0]).toMatchObject({ id: "alice", role: "admin", disabled: false });
  });

  it("asks twice on a terminal and stops when the passwords differ", async () => {
    const res = await h.run(["user", "create", "alice"], { env: root, interactive: true, secrets: ["alice-password", "alice-passwrod"] });
    expect(res.code).toBe(1);
    expect(res.err).toContain("The two passwords differ.");
    expect((await h.svc.services.users.listUsers()).map((u) => u.id)).not.toContain("alice");
  });

  it("disables, enables and resets a password", async () => {
    const disabled = await h.run(["user", "disable", "mia"], { env: root });
    expect(disabled.out).toContain("Disabled mia");
    expect((await h.svc.services.users.listUsers()).find((u) => u.id === "mia")?.disabled).toBe(true);
    expect((await h.run(["user", "disable", "mia"], { env: root })).err).toMatch(/^CONFLICT: User "mia" is already disabled\.\n {2}\S/);
    expect((await h.run(["user", "enable", "mia"], { env: root })).out).toContain("Enabled mia");

    const reset = await h.run(["user", "reset-password", "mia"], { env: root, secrets: ["fresh-password"] });
    expect(reset.code).toBe(0);
    expect(await signIn("mia", "fresh-password")).toBeTruthy();
  });

  it("shows the server's message and hint to a member", async () => {
    const res = await h.run(["user", "list"], { env: { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken } });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^FORBIDDEN: Listing users needs an admin; mia is a member\.\n {2}Ask an admin/);
  });

  it("says when a user doesn't exist", async () => {
    const res = await h.run(["user", "enable", "nobody"], { env: root });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^NOT_FOUND: /);
  });
});
