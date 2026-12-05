// SCAFF-9: list:// links through the link registry, on both dialects, and the activity columns of a list subject.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Scaffold, type LinkRegistry, type ScaffoldError } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "../src/index.js";
import { freshDatabase } from "./db.js";

let scaffold: Scaffold<any>;
let links: LinkRegistry;
let drop: () => Promise<void>;
let webId: string;
let betaId: string;

beforeEach(async () => {
  const fresh = await freshDatabase();
  drop = fresh.drop;
  scaffold = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  links = scaffold.services.links;
  webId = (await scaffold.services.spaces.createSpace({ name: "Website", key: "WEB" })).id;
  await scaffold.services.spaces.createSpace({ name: "Mobile", key: "MOB" });
  betaId = (await scaffold.services.lists.createList({ space: "WEB", name: "Beta launch", milestone: true })).id;
  await scaffold.services.lists.createList({ space: "MOB", name: "Beta launch" });
});

afterEach(async () => {
  try {
    await scaffold?.close();
  } finally {
    await drop?.();
  }
});

describe("list:// links", () => {
  it("parses KEY/name and ids, and refuses anything else with a hint", () => {
    expect(links.parse("list://WEB/Beta launch")).toMatchObject({ scheme: "list", target: "WEB/Beta launch" });
    expect(links.parse("list://web/Q1/2027")).toMatchObject({ target: "web/Q1/2027" });
    expect(links.parse(`list://${betaId}`)).toMatchObject({ target: betaId });
    for (const bad of ["list://Beta", "list://WEB/", "list://WEB/Beta#x", "list://W_B/Beta"]) {
      let err: ScaffoldError | undefined;
      try {
        links.parse(bad);
      } catch (e) {
        err = e as ScaffoldError;
      }
      expect(err?.code, bad).toBe("VALIDATION");
      expect(err?.hint, bad).toMatch(/^Use list:\/\//);
    }
  });

  it("describes a batch by name (any case) or id, with its space and archived state", async () => {
    const uris = ["list://WEB/Beta launch", "list://web/beta LAUNCH", `list://${betaId}`, "list://MOB/Beta launch", "list://WEB/Nope", "list://lst_missing"];
    const out = await links.describe(uris);
    const view = (u: string) => {
      const d = out.get(u)!;
      return [d.exists, d.kind, d.title, d.readable, d.parent, d.archived];
    };
    expect(uris.map(view)).toEqual([
      [true, "list", "Beta launch", "list://WEB/Beta launch", `space://${webId}`, undefined],
      [true, "list", "Beta launch", "list://WEB/Beta launch", `space://${webId}`, undefined],
      [true, "list", "Beta launch", "list://WEB/Beta launch", `space://${webId}`, undefined],
      [true, "list", "Beta launch", "list://MOB/Beta launch", expect.stringMatching(/^space:\/\/spc_/), undefined],
      [false, null, null, null, undefined, undefined],
      [false, null, null, null, undefined, undefined],
    ]);
    expect(out.get("list://WEB/Beta launch")!.stable).toBe(`list://${betaId}`);
    await scaffold.services.lists.updateList({ list: betaId, archived: true });
    expect((await links.describe([`list://${betaId}`])).get(`list://${betaId}`)).toMatchObject({ exists: true, archived: true });
  });

  it("round-trips readable and stable, and follows a rename", async () => {
    const stable = (await links.normalize(["list://WEB/Beta launch"], "stable")).get("list://WEB/Beta launch")!;
    expect(stable).toBe(`list://${betaId}`);
    expect((await links.normalize([stable], "readable")).get(stable)).toBe("list://WEB/Beta launch");
    await scaffold.services.lists.updateList({ list: betaId, name: "Beta #2" });
    // A "#" can't sit in a link's target, so such a list reads as its id.
    expect((await links.describe([stable])).get(stable)).toMatchObject({ title: "Beta #2", readable: stable });
    await scaffold.services.lists.updateList({ list: betaId, name: "Beta" });
    expect((await links.normalize([stable], "readable")).get(stable)).toBe("list://WEB/Beta");
    await expect(links.normalize(["list://WEB/Beta launch"], "stable")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("TaskerSubjectActivity", () => {
  it("places a list's entries in its space and a task's in the task, and nothing else", async () => {
    const task = (await scaffold.services.taskWrites.createTasks({ list: betaId, tasks: [{ title: "Ship it" }] })).created[0]!;
    const port = new TaskerSubjectActivity();
    const db = scaffold.db;
    expect(await port.columns(db, `list://${betaId}`)).toEqual({ space_id: webId });
    expect(await port.columns(db, `task://${task.id}`)).toEqual({ task_id: task.id, space_id: webId });
    expect(await port.columns(db, "list://lst_missing")).toEqual({});
    expect(await port.columns(db, "list://WEB/Beta launch")).toEqual({});
    expect(await port.columns(db, "space://spc_1")).toEqual({});
  });
});
