// PLAT-13: creates that check a unique key and then insert. A concurrent create can pass the check
// too; the second insert then hits the unique index, which comes back as the CONFLICT (with its
// hint) the check would have thrown, not a raw database error.
import { conflictOnDuplicate, isUniqueViolation, Scaffold, ScaffoldError } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { taskerModule } from "../src/index.js";
import { freshDatabase } from "./db.js";
import { whileInsertHeld } from "./held-insert.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

let rawDb: any;
const probe = { name: "probe", migrations: {}, createServices: (root: { db: unknown }) => ((rawDb = root.db), {}) };

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, probe] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  return { svc, url: db.url };
}

function conflict(settled: PromiseSettledResult<unknown>) {
  expect(settled.status).toBe("rejected");
  const err = (settled as PromiseRejectedResult).reason;
  expect(err).toBeInstanceOf(ScaffoldError);
  expect(err.code).toBe("CONFLICT");
  expect(err.hint).toBeTruthy();
  return err as ScaffoldError;
}

const ts = "2026-12-22T00:00:00.000Z";

describe("the unique-violation helper", () => {
  it("turns a duplicate insert into the given CONFLICT and leaves other errors alone", async () => {
    await open();
    let n = 0;
    const insert = (key: string) => rawDb.insertInto("spaces").values({ id: `spc_${key}${++n}`, key, name: key, description: null, next_task_number: 1, created_at: ts, updated_at: ts, archived_at: null }).execute();
    await insert("ONE");
    const dup = await insert("ONE").catch((e: unknown) => e);
    expect(isUniqueViolation(dup)).toBe(true);
    expect(isUniqueViolation(dup, "spaces_key_key")).toBe(true);
    expect(isUniqueViolation(dup, "other_idx")).toBe(false);
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);

    const taken = () => new ScaffoldError("CONFLICT", "Taken.", "Pick another key.");
    await expect(conflictOnDuplicate(insert("ONE"), taken, "spaces_key_key")).rejects.toMatchObject({ code: "CONFLICT", hint: "Pick another key." });
    await expect(conflictOnDuplicate(() => insert("TWO"), taken)).resolves.toBeDefined();
    // A violation of another constraint, or another error, is rethrown as it is.
    await expect(conflictOnDuplicate(insert("TWO"), taken, "other_idx")).rejects.toMatchObject({ code: "23505" });
    const notNull = rawDb.insertInto("spaces").values({ id: "spc_x", key: null, name: "x", next_task_number: 1, created_at: ts, updated_at: ts }).execute();
    await expect(conflictOnDuplicate(notNull, taken)).rejects.toMatchObject({ code: "23502" });
  });
});

describe("concurrent creates on a unique key", () => {
  it("createSpace: a space key taken meanwhile is a CONFLICT", async () => {
    const { svc, url } = await open();
    const settled = await whileInsertHeld(
      url,
      "spaces",
      `insert into spaces (id, key, name, next_task_number, created_at, updated_at) values ('spc_other', 'WEB', 'Other', 1, $1, $1)`,
      [ts],
      () => svc.services.spaces.createSpace({ name: "Website", key: "WEB" }),
    );
    expect(conflict(settled).message).toBe('Space key "WEB" is already used.');
    expect((await svc.services.spaces.listSpaces()).map((s) => s.name)).toEqual(["Other"]);
  });

  it("createUser: an actor created meanwhile is a CONFLICT", async () => {
    const { svc, url } = await open();
    const settled = await whileInsertHeld(
      url,
      "actors",
      `insert into actors (id, kind, created_at) values ('alice', 'human', $1)`,
      [ts],
      () => svc.services.users.createUser({ id: "alice", password: "alice-password" }),
    );
    expect(conflict(settled).message).toBe('"alice" was just created by another call.');
    // Trying again works: an existing human can be made a user.
    await expect(svc.services.users.createUser({ id: "alice", password: "alice-password" })).resolves.toMatchObject({ id: "alice" });
  });

  it("registerAgent: an id created meanwhile is a CONFLICT", async () => {
    const { svc, url } = await open();
    const settled = await whileInsertHeld(
      url,
      "actors",
      `insert into actors (id, kind, display_name, created_at, owner_id) values ('bot', 'agent', 'Other bot', $1, 'someone')`,
      [ts],
      () => svc.services.actors.registerAgent({ id: "bot", display_name: "Bot" }),
    );
    expect(conflict(settled).message).toBe('"bot" was just created by another call.');
  });
});
