// The server's host commands (docs/suite/instance.md §4, decisions.md D89 (3)): `init`, `migrate` and
// `reset-admin`, beside the database with no token, as `scaffold server ...` runs them.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HOST_ACTOR, type HostIo } from "../src/host/host-io.js";
import { runHostCommand } from "../src/host/host-command.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

let url: string;
let drop: () => Promise<void>;
let svc: ServerScaffold;

beforeEach(async () => {
  const db = await freshDatabase();
  url = db.url;
  drop = db.drop;
  svc = await openServer({ databaseUrl: url, actor: { id: "elly", kind: "human" }, register: false });
});
afterEach(async () => {
  await svc.close();
  await drop();
});

async function host(argv: string[], opts: { secrets?: string[]; interactive?: boolean } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const secrets = [...(opts.secrets ?? [])];
  const io: HostIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    readSecret: async () => secrets.shift() ?? "",
    interactive: opts.interactive ?? false,
    open: () => openServer({ databaseUrl: url, actor: HOST_ACTOR }),
  };
  const code = await runHostCommand(argv, io);
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const tokenIn = (text: string) => text.match(/^ {2}(scf_\S+)$/m)?.[1];
const signIn = (username: string, password: string) => svc.services.sessions.signIn({ username, password }, { ip: null });
const activity = async () => (await svc.db.selectFrom("activity").select(["actor_id", "action", "summary"]).orderBy("id").execute()) as { actor_id: string; action: string; summary: string }[];

describe("scaffold server init", () => {
  it("creates the first admin and prints an admin token for the CLI", async () => {
    const res = await host(["init", "--admin", "Alice", "--name", "Alice Smith"], { secrets: ["alice-password"] });
    expect(res.err).toBe("");
    expect(res.code).toBe(0);
    expect(res.out).toContain("Created the admin user alice (Alice Smith)");
    const token = tokenIn(res.out)!;
    const me = (await svc.authenticate(token))!;
    expect([me.actor.id, me.actor.kind, me.role]).toEqual(["alice", "human", "admin"]);
    expect((await signIn("alice", "alice-password"))?.role).toBe("admin");
    expect((await activity()).find((e) => e.action === "user_created")).toMatchObject({ actor_id: "host", summary: "Server host created an admin user Alice Smith" });
  });

  it("runs once: a database with users is refused, naming reset-admin", async () => {
    await host(["init", "--admin", "alice"], { secrets: ["alice-password"] });
    const again = await host(["init", "--admin", "bob"], { secrets: ["bob-password"] });
    expect(again.code).toBe(1);
    expect(again.err).toContain("already has 1 user (alice)");
    expect(again.err).toContain("scaffold server reset-admin <user>");
    expect((await svc.services.users.listUsers()).map((u) => u.id)).toEqual(["alice"]);
  });

  it("needs --admin, a password long enough, and the same one twice on a terminal", async () => {
    expect((await host(["init"])).err).toContain("Pass --admin <username>");
    expect((await host(["init", "--admin", "alice"], { secrets: ["short"] })).code).toBe(1);
    const typo = await host(["init", "--admin", "alice"], { interactive: true, secrets: ["alice-password", "alice-passwrod"] });
    expect(typo.err).toContain("The two passwords differ.");
    expect(await svc.services.users.listUsers()).toEqual([]);
  });
});

describe("scaffold server reset-admin", () => {
  it("makes a disabled member an enabled admin with a new password, ending their sessions", async () => {
    await svc.services.users.createUser({ id: "mia", password: "mia-password" });
    const session = await signIn("mia", "mia-password");
    await svc.services.users.disableUser("mia");
    const res = await host(["reset-admin", "mia"], { secrets: ["fresh-password"] });
    expect(res.code).toBe(0);
    expect(res.out).toContain("mia is an enabled admin again");
    expect((await svc.services.users.listUsers()).find((u) => u.id === "mia")).toMatchObject({ role: "admin", disabled: false });
    expect(await svc.services.sessions.authenticate(session!.id)).toBeNull();
    expect((await signIn("mia", "fresh-password"))?.role).toBe("admin");
    expect((await svc.authenticate(tokenIn(res.out)!))!.role).toBe("admin");
    expect((await activity()).find((e) => e.action === "admin_restored")?.summary).toBe("Server host reset the password of mia, made them an admin, enabled them and ended 0 sessions on the server host (reset-admin)");
  });

  it("creates the user when missing, and refuses an agent", async () => {
    expect((await host(["reset-admin", "zoe"], { secrets: ["zoe-password"] })).code).toBe(0);
    expect((await signIn("zoe", "zoe-password"))?.role).toBe("admin");
    await svc.services.tokens.createToken({ actor: "ci-bot", kind: "agent" });
    const agent = await host(["reset-admin", "ci-bot"], { secrets: ["bot-password"] });
    expect(agent.code).toBe(1);
    expect(agent.err).toContain('"ci-bot" is an agent');
  });
});

describe("the other host commands", () => {
  it("migrate reports the database, and help and unknown commands print the usage", async () => {
    expect((await host(["migrate"])).out).toMatch(/^Database .+ is up to date/);
    expect((await host(["help"])).out).toContain("scaffold-server init --admin <username>");
    expect((await host(["frobnicate"])).code).toBe(2);
    expect((await host(["reset-admin"])).code).toBe(2);
  });
});
