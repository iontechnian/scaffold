// PLAT-5: the link registry with fake modules (no Tasker): parsing, unknown and unchecked schemes,
// scheme conflicts, batching per scheme, missing objects and both forms. Tasker's own resolvers are
// tested against real data in tasker-core/test/links.test.ts.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ActivityLogger, ActorScope, defaultIdGenerator, LinkRegistry, Scaffold, ScaffoldError, splitLink, type LinkResolver, type LinkTarget, type ParsedLink, systemClock, type ScaffoldModule, withNeeds } from "../src/index.js";
import { platformTables } from "./platform-tables.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const actor = { id: "elly", kind: "human" as const };
// Each test opens a fresh Postgres schema (the shared helper, decisions.md D86).
let base: { databaseUrl: string; actor: typeof actor; register: false };
let drop: () => Promise<void>;
beforeEach(async () => {
  const db = await freshDatabase();
  base = { databaseUrl: db.url, actor, register: false };
  drop = db.drop;
});
afterEach(() => drop());

/** A fake `note://n1` resolver over an in-memory list; `n1` is readable, `id-n1` stable. Records each describe call. */
function noteResolver(existing: Record<string, string>, calls: string[][] = []): LinkResolver {
  return {
    schemes: ["note"],
    parse(uri: string): ParsedLink {
      const link = splitLink(uri);
      if (!/^(id-)?n\d+$/.test(link.target)) throw new ScaffoldError("VALIDATION", `"${uri}" is not a note link.`, "Use note://n<number>.");
      return link;
    },
    async describe(_db, links): Promise<Map<string, LinkTarget>> {
      calls.push(links.map((l) => l.uri));
      const out = new Map<string, LinkTarget>();
      for (const l of links) {
        const name = l.target.replace(/^id-/, "");
        const title = existing[name];
        if (title) out.set(l.uri, { kind: "note", title, stable: `note://id-${name}`, readable: `note://${name}` });
      }
      return out;
    },
  };
}

const module = (name: string, links: LinkResolver[]): ScaffoldModule<{}> => ({ name, migrations: {}, links, createServices: () => ({}) });
const registry = (...resolvers: LinkResolver[]) => new LinkRegistry(null as never, [{ name: "notes", links: resolvers }]);

const thrown = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as ScaffoldError;
  }
  throw new Error("expected a throw");
};

describe("LinkRegistry.parse", () => {
  const links = registry(noteResolver({}));

  it("splits a link into scheme, target and fragment", () => {
    expect(links.parse("note://n1")).toEqual({ uri: "note://n1", scheme: "note", target: "n1", fragment: null });
    expect(links.parse("NOTE://n1")).toMatchObject({ scheme: "note" });
    expect(links.parse("file://src/index.ts#L10-L20")).toEqual({ uri: "file://src/index.ts#L10-L20", scheme: "file", target: "src/index.ts", fragment: "L10-L20" });
    expect(links.parse("https://github.com/x/y/pull/1")).toMatchObject({ scheme: "https", target: "github.com/x/y/pull/1" });
    // A trailing "#" is an empty fragment, not none, so a resolver that refuses fragments sees it.
    expect(links.parse("file://README.md#")).toMatchObject({ target: "README.md", fragment: "" });
  });

  it("refuses whitespace around a link rather than trimming it", () => {
    for (const bad of [" note://n1", "note://n1 ", "\tfile://README.md\n"]) {
      const err = thrown(() => links.parse(bad));
      expect(err.code, bad).toBe("VALIDATION");
      expect(err.hint, bad).toBe("Remove the leading and trailing whitespace from the link.");
    }
  });

  it("refuses an unknown scheme with a hint listing the known ones", () => {
    const err = thrown(() => links.parse("doc://arch/overview"));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toBe('Unknown link scheme "doc" in "doc://arch/overview".');
    expect(err.hint).toBe("Known schemes: file://, https://, note://.");
  });

  it("refuses what isn't a link, and what the owning resolver calls malformed", () => {
    for (const bad of ["n1", "note:n1", "note://", "://n1", ""]) expect(thrown(() => links.parse(bad)).code).toBe("VALIDATION");
    expect(thrown(() => links.parse("note://x")).message).toBe('"note://x" is not a note link.');
    // Unchecked schemes aren't checked beyond their shape.
    expect(links.parse("file://anything at all")).toMatchObject({ target: "anything at all" });
  });
});

describe("LinkRegistry.describe and normalize", () => {
  it("calls each resolver once per call with every link of its scheme, and labels unchecked and missing links", async () => {
    const calls: string[][] = [];
    const links = registry(noteResolver({ n1: "First", n2: "Second" }, calls));
    const out = await links.describe(["note://n1", "https://example.com", "note://id-n2", "note://n3", "note://n1"]);
    expect(calls).toEqual([["note://n1", "note://id-n2", "note://n3"]]);
    expect([...out.keys()]).toEqual(["note://n1", "note://id-n2", "note://n3", "https://example.com"]);
    expect(out.get("note://n1")).toEqual({ uri: "note://n1", scheme: "note", checked: true, exists: true, kind: "note", title: "First", stable: "note://id-n1", readable: "note://n1" });
    expect(out.get("note://n3")).toEqual({ uri: "note://n3", scheme: "note", checked: true, exists: false, kind: null, title: null, stable: null, readable: null });
    expect(out.get("https://example.com")).toEqual({ uri: "https://example.com", scheme: "https", checked: false, exists: null, kind: "web", title: null, stable: "https://example.com", readable: "https://example.com" });
  });

  it("parses every link before reading anything", async () => {
    const calls: string[][] = [];
    const links = registry(noteResolver({ n1: "First" }, calls));
    await expect(links.describe(["note://n1", "ftp://x"])).rejects.toThrow('Unknown link scheme "ftp"');
    expect(calls).toEqual([]);
  });

  it("normalizes both ways; a missing object fails for stable and stays as given for readable", async () => {
    const links = registry(noteResolver({ n1: "First" }));
    expect(await links.normalize(["note://n1", "note://id-n1", "file://README.md"], "stable")).toEqual(
      new Map([
        ["note://n1", "note://id-n1"],
        ["note://id-n1", "note://id-n1"],
        ["file://README.md", "file://README.md"],
      ]),
    );
    expect(await links.normalize(["note://id-n1", "note://id-n9"], "readable")).toEqual(
      new Map([
        ["note://id-n1", "note://n1"],
        ["note://id-n9", "note://id-n9"],
      ]),
    );
    await expect(links.normalize(["note://n1", "note://n9"], "stable")).rejects.toMatchObject({ code: "NOT_FOUND", message: 'Linked object "note://n9" not found.' });
  });
});

describe("the registry in Scaffold.open", () => {
  it("is built from every module's links and served as services.links", async () => {
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables, module("notes", [noteResolver({ n1: "First" })])] });
    try {
      expect(scaffold.services.links.schemes()).toEqual(["file", "https", "note"]);
      expect((await scaffold.services.links.describe(["note://n1"])).get("note://n1")?.title).toBe("First");
    } finally {
      await scaffold.close();
    }
  });

  it("uses the resolvers a module builds from its needs (linksWith) once withNeeds supplies them", async () => {
    // DIAG-1 (decisions.md D51): Docs' doc:// resolver checks fragments with kinds other modules supply.
    const notes: ScaffoldModule<{}, { titles: Record<string, string> }> = {
      name: "notes",
      migrations: {},
      links: [noteResolver({ n1: "Bare" })],
      linksWith: (needs) => [noteResolver(needs.titles)],
      createServices: () => ({}),
    };
    const bare = await Scaffold.open({ ...base, modules: [platformTables, notes as ScaffoldModule<{}>] });
    const supplied = await Scaffold.open({ ...base, modules: [platformTables, withNeeds(notes, { titles: { n1: "Supplied" } })] });
    try {
      expect((await bare.services.links.describe(["note://n1"])).get("note://n1")?.title).toBe("Bare");
      expect((await supplied.services.links.describe(["note://n1"])).get("note://n1")?.title).toBe("Supplied");
      expect("linksWith" in withNeeds(notes, { titles: {} })).toBe(false);
    } finally {
      await bare.close();
      await supplied.close();
    }
  });

  it("refuses a scheme claimed by two modules, twice by one, or one the platform accepts unchecked", async () => {
    const a = module("a", [noteResolver({})]);
    const b = module("b", [noteResolver({})]);
    await expect(Scaffold.open({ ...base, modules: [a, b] })).rejects.toMatchObject({ code: "CONFLICT", message: 'Link scheme "note" is claimed by both module "a" and module "b".' });
    const web = module("web", [{ ...noteResolver({}), schemes: ["https"] }]);
    await expect(Scaffold.open({ ...base, modules: [web] })).rejects.toMatchObject({
      code: "CONFLICT",
      message: 'Link scheme "https" is claimed by both the platform (accepted unchecked) and module "web".',
    });
    const twice = module("twice", [noteResolver({}), noteResolver({})]);
    await expect(Scaffold.open({ ...base, modules: [twice] })).rejects.toMatchObject({ code: "CONFLICT", message: 'Module "twice" claims the link scheme "note" twice.' });
    const bad = module("bad", [{ ...noteResolver({}), schemes: ["Note://"] }]);
    await expect(Scaffold.open({ ...base, modules: [bad] })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("the registry in get_activity's subject filter", () => {
  it("normalizes an exact subject to its stable form, and matches schemes no module resolves as given", async () => {
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables, module("notes", [noteResolver({ n1: "First" })])] });
    try {
      const logger = new ActivityLogger(new ActorScope({ id: "elly", kind: "human", display_name: null }), systemClock, defaultIdGenerator, scaffold.services.links);
      // The logger stores note://n1 in its stable form, like the filter looks it up.
      for (const subject of ["note://n1", "task://tsk_1", "file://README.md"]) await scaffold.db.transaction().execute((trx) => logger.log(trx, { subject, action: "edited", summary: `edited ${subject}` }));
      const subjectsOf = async (subject: string) => (await scaffold.services.activity.getActivity({ subject })).entries.map((e) => e.subject);
      expect(await subjectsOf("note://n1")).toEqual(["note://id-n1"]);
      expect(await subjectsOf("note://id-n1")).toEqual(["note://id-n1"]);
      // No module here owns task://, so it is matched as given instead of refused.
      expect(await subjectsOf("task://tsk_1")).toEqual(["task://tsk_1"]);
      expect(await subjectsOf("task://WEB-1")).toEqual([]);
      expect(await subjectsOf("file://README.md")).toEqual(["file://README.md"]);
      await expect(scaffold.services.activity.getActivity({ subject: "note://n9" })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(scaffold.services.activity.getActivity({ subject: "note://n1#top" })).rejects.toMatchObject({ code: "VALIDATION", hint: 'Drop the "#top" part: filter by "note://n1".' });
    } finally {
      await scaffold.close();
    }
  });

  it("keeps a deleted object's history under its stable URI, and refuses the readable form after the deletion", async () => {
    const notes: Record<string, string> = { n1: "First" };
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables, module("notes", [noteResolver(notes)])] });
    try {
      const logger = new ActivityLogger(new ActorScope({ id: "elly", kind: "human", display_name: null }), systemClock, defaultIdGenerator, scaffold.services.links);
      const log = (subject: string | null | undefined) => scaffold.db.transaction().execute((trx) => logger.log(trx, { subject, action: "edited", summary: `edited ${subject}` }));
      await log("note://n1");
      delete notes.n1;
      // Logged after the deletion: the stable form joins the earlier entries, the readable form is refused.
      await log("note://id-n1");
      await expect(log("note://n1")).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("stable URI") });
      // A stable form with nothing stored under it is refused too: nothing tells it from a typo.
      await expect(log("note://id-n2")).rejects.toMatchObject({ code: "NOT_FOUND" });
      const { entries } = await scaffold.services.activity.getActivity({ subject: "note://" });
      expect(entries.map((e) => e.subject)).toEqual(["note://id-n1", "note://id-n1"]);
    } finally {
      await scaffold.close();
    }
  });

  it("treats a null subject as absent, and refuses an explicit one outside a transaction or rolls the transaction back", async () => {
    const scaffold = await Scaffold.open({ ...base, modules: [platformTables, module("notes", [noteResolver({ n1: "First" })])] });
    try {
      const logger = new ActivityLogger(new ActorScope({ id: "elly", kind: "human", display_name: null }), systemClock, defaultIdGenerator, scaffold.services.links, () => "note://default");
      // Untyped callers may pass null; it means "no subject", like undefined, and works on the root handle.
      await logger.log(scaffold.db, { subject: null, action: "edited", summary: "null subject" });
      await logger.log(scaffold.db, { action: "edited", summary: "no subject" });
      // An explicit subject can be refused, so it must be logged on the mutation's transaction.
      await expect(logger.log(scaffold.db, { subject: "note://n1", action: "edited", summary: "root" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("trx") });
      // A refusal inside the transaction rolls back what the mutation wrote before it.
      await expect(
        scaffold.db.transaction().execute(async (trx) => {
          await logger.log(trx, { subject: "note://n1", action: "edited", summary: "mutation" });
          await logger.log(trx, { subject: "note://n1#top", action: "edited", summary: "refused" });
        }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      const { entries } = await scaffold.services.activity.getActivity({});
      expect(entries.map((e) => [e.subject, e.summary])).toEqual([
        ["note://default", "null subject"],
        ["note://default", "no subject"],
      ]);
    } finally {
      await scaffold.close();
    }
  });
});
