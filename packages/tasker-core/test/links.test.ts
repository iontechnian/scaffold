// PLAT-5: Tasker's task:// and space:// resolvers through platform-core's link registry, on both
// dialects. Includes a fake module that only sees `platform.links`, to show another module can
// describe and normalize Tasker's links without importing tasker-core.
import type { KyselyPlugin, PluginTransformQueryArgs, PluginTransformResultArgs, QueryResult, RootOperationNode, UnknownRow } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Scaffold, type LinkDescription, type LinkRegistry, type ScaffoldError, type ScaffoldModule } from "@scaffold/platform-core";
import { taskerModule } from "../src/index.js";
import { freshDatabase } from "./db.js";

/** Counts the queries run through the handle it is added to (`db.withPlugin(counter)`). */
class QueryCounter implements KyselyPlugin {
  count = 0;
  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    this.count++;
    return args.node;
  }
  async transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return args.result;
  }
}

/** Stands in for Docs or Evidence: it gets the registry through `platform`, like any module's service. */
const reader: ScaffoldModule<{ reader: { links: LinkRegistry } }> = {
  name: "reader",
  migrations: {},
  createServices: (_root, _scope, _needs, platform) => ({ reader: { links: platform.links } }),
};

let scaffold: Scaffold<any>;
let links: LinkRegistry;
let drop: () => Promise<void>;
let taskId: string;
let otherTaskId: string;
let spaceId: string;

beforeEach(async () => {
  const fresh = await freshDatabase();
  drop = fresh.drop;
  scaffold = await Scaffold.open({ modules: [taskerModule, reader] as const, databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  links = scaffold.services.reader.links;
  spaceId = (await scaffold.services.spaces.createSpace({ name: "Website", key: "WEB" })).id;
  await scaffold.services.spaces.createSpace({ name: "Docs", key: "DOC" });
  const { created } = await scaffold.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "First" }, { title: "Second" }] });
  taskId = created[0].id;
  otherTaskId = (await scaffold.services.taskWrites.createTasks({ space: "DOC", tasks: [{ title: "Elsewhere" }] })).created[0].id;
});

afterEach(async () => {
  try {
    await scaffold?.close();
  } finally {
    await drop?.();
  }
});

describe("task:// and space:// links", () => {
  it("is the same registry the scope serves as services.links", () => {
    expect(links).toBe(scaffold.services.links);
    expect(links.schemes()).toEqual(["file", "folder", "https", "list", "space", "task"]);
  });

  it("parses refs, ids and keys, and refuses malformed task and space links with a hint", () => {
    expect(links.parse("task://WEB-1")).toMatchObject({ scheme: "task", target: "WEB-1" });
    expect(links.parse(`task://${taskId}`)).toMatchObject({ target: taskId });
    expect(links.parse("space://web")).toMatchObject({ scheme: "space", target: "web" });
    for (const bad of ["task://WEB", "task://WEB-1#x", "task://WEB-1#", "task://-1", "space://WEB-1", "space://a_b"]) {
      let err: ScaffoldError | undefined;
      try {
        links.parse(bad);
      } catch (e) {
        err = e as ScaffoldError;
      }
      expect(err?.code, bad).toBe("VALIDATION");
      expect(err?.hint, bad).toMatch(/^Use (task|space):\/\//);
    }
  });

  it("describes a batch with one query per scheme, by ref, id or key, including missing objects", async () => {
    const counter = new QueryCounter();
    const uris = ["task://WEB-1", `task://${otherTaskId}`, "task://web-2", "task://WEB-99", "task://tsk_missing", "space://WEB", `space://${spaceId}`, "space://NOPE", "https://example.com/pr/1"];
    const out = await links.describe(uris, scaffold.db.withPlugin(counter));
    expect(counter.count).toBe(2);
    const view = (d: LinkDescription | undefined) => d && [d.exists, d.kind, d.title, d.readable];
    expect(uris.map((u) => view(out.get(u)))).toEqual([
      [true, "task", "First", "task://WEB-1"],
      [true, "task", "Elsewhere", "task://DOC-1"],
      [true, "task", "Second", "task://WEB-2"],
      [false, null, null, null],
      [false, null, null, null],
      [true, "space", "Website", "space://WEB"],
      [true, "space", "Website", "space://WEB"],
      [false, null, null, null],
      [null, "web", null, "https://example.com/pr/1"],
    ]);
    expect(out.get("task://WEB-1")?.stable).toBe(`task://${taskId}`);
    expect(out.get("space://WEB")?.stable).toBe(`space://${spaceId}`);

    // Only one scheme: one query; nothing checked: none.
    const one = new QueryCounter();
    await links.describe(["task://WEB-1", "task://WEB-2", "task://DOC-1"], scaffold.db.withPlugin(one));
    expect(one.count).toBe(1);
    const none = new QueryCounter();
    await links.describe(["file://README.md", "https://example.com"], scaffold.db.withPlugin(none));
    expect(none.count).toBe(0);
  });

  it("finds a ref written with leading zeros, and gives its readable form without them", async () => {
    const out = await links.describe(["task://WEB-01", "task://web-002"]);
    expect(out.get("task://WEB-01")).toMatchObject({ exists: true, title: "First", stable: `task://${taskId}`, readable: "task://WEB-1" });
    expect(out.get("task://web-002")).toMatchObject({ exists: true, title: "Second", readable: "task://WEB-2" });
    expect((await links.normalize(["task://WEB-01"], "stable")).get("task://WEB-01")).toBe(`task://${taskId}`);
  });

  it("reports a ref number beyond the integer column as missing without failing the batch", async () => {
    const huge = ["task://WEB-2147483648", "task://WEB-99999999999", "task://WEB-123456789012345678901234567890"];
    const out = await links.describe(["task://WEB-1", ...huge]);
    expect(out.get("task://WEB-1")).toMatchObject({ exists: true, title: "First" });
    for (const uri of huge) expect(out.get(uri), uri).toMatchObject({ exists: false, stable: null });
    // Only out-of-range refs: the query still runs (on ids/refs = none) and finds nothing.
    expect((await links.describe(["task://WEB-99999999999"])).get("task://WEB-99999999999")?.exists).toBe(false);
    expect((await links.normalize(huge, "readable")).get(huge[1]!)).toBe(huge[1]);
  });

  it("round-trips readable to stable to readable", async () => {
    const readable = ["task://WEB-1", "task://DOC-1", "space://WEB", "space://DOC", "file://src/index.ts#L1-L5"];
    const stable = await links.normalize(readable, "stable");
    expect(stable.get("task://WEB-1")).toBe(`task://${taskId}`);
    expect(stable.get("space://WEB")).toBe(`space://${spaceId}`);
    expect(stable.get("file://src/index.ts#L1-L5")).toBe("file://src/index.ts#L1-L5");
    const back = await links.normalize([...stable.values()], "readable");
    expect(readable.map((u) => back.get(stable.get(u)!))).toEqual(readable);
  });

  it("labels with the current title: a stored stable link shows a renamed space's new name", async () => {
    const stable = (await links.normalize(["space://WEB"], "stable")).get("space://WEB")!;
    await scaffold.services.spaces.updateSpace({ space: "WEB", name: "Site" });
    expect((await links.describe([stable])).get(stable)).toMatchObject({ exists: true, title: "Site", readable: "space://WEB" });
  });

  it("says when a space is archived (GitHub leaves archived spaces out of matching, GH-5)", async () => {
    expect((await links.describe(["space://WEB"])).get("space://WEB")).not.toHaveProperty("archived");
    await scaffold.services.spaces.updateSpace({ space: "WEB", archived: true });
    expect((await links.describe(["space://WEB"])).get("space://WEB")).toMatchObject({ exists: true, archived: true });
  });

  it("refuses to normalize a missing object to the stable form, and shows it as given", async () => {
    await expect(links.normalize(["task://WEB-1", "task://WEB-99"], "stable")).rejects.toMatchObject({ code: "NOT_FOUND", message: 'Linked object "task://WEB-99" not found.' });
    expect((await links.normalize(["task://tsk_gone"], "readable")).get("task://tsk_gone")).toBe("task://tsk_gone");
  });

  it("describes inside a transaction when given the transaction", async () => {
    const title = await scaffold.db.transaction().execute(async (trx) => (await links.describe(["task://WEB-1"], trx)).get("task://WEB-1")?.title);
    expect(title).toBe("First");
  });
});
