// DOCS-17: the block registry (docs/suite/docs.md §10): finding blocks in markdown, checking them on
// save, and get_doc's outline lines, `blocks`, `blocks: false` and `#block=`, with a test kind.
import { invalid, Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { type BlockDTO, type BlockKind, BlockKindRegistry, docsModule, findBlocks, type OutlineEntry, type SectionDTO } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const PROBE_KEYS = ["id", "value", "fail"];
/** How many blocks each `resolve` call of the probe kind got. */
let resolveCalls: number[] = [];

/** A test block kind: ```probe fences holding `key: value` lines. */
const probeKind: BlockKind = {
  name: "probe",
  match: { fence: "probe" },
  description: "A test block: `key: value` lines with id, value and fail.",
  parse(source) {
    const data: Record<string, string> = {};
    for (const line of source.body.split("\n")) {
      if (!line.trim()) continue;
      const m = /^([\w-]+):\s*(.*)$/.exec(line);
      if (!m) return { ...source, id: null, error: { code: "VALIDATION", message: `"${line}" isn't a key: value line.`, hint: "Write one key: value per line." } };
      data[m[1]!] = m[2]!;
    }
    return { ...source, id: data.id ?? null, fields: { written: data }, data };
  },
  validate(block) {
    const data = block.data as Record<string, string>;
    const bad = Object.keys(data).find((k) => !PROBE_KEYS.includes(k));
    if (bad) throw invalid(`Unknown key "${bad}".`, `Valid keys: ${PROBE_KEYS.join(", ")}.`);
  },
  async resolve(blocks, context) {
    resolveCalls.push(blocks.length);
    return blocks.map((b) => {
      const data = b.data as Record<string, string>;
      return data.fail ? { ...b, error: { code: "NOT_FOUND", message: `Nothing called ${data.fail}.`, hint: "Name something that exists." } } : { ...b, content: { value: data.value, page: context.page?.uri } };
    });
  },
  describe(block) {
    return block.content ? `probe: ${block.content.value}` : `probe: ${(block.data as Record<string, string>).value} (unresolved)`;
  },
};

/** A kind whose resolution always fails. */
const boomKind: BlockKind = {
  name: "boom",
  match: { fence: "boom" },
  description: "Always fails.",
  parse: (source) => ({ ...source, id: null }),
  resolve: async () => {
    throw new ScaffoldError("CONFLICT", "Boom.", "Try again.");
  },
  describe: () => "boom",
};

/** A kind whose resolution runs a failing SQL statement, as a kind querying a missing table would. */
const sqlFailKind: BlockKind = {
  name: "sqlfail",
  match: { fence: "sqlfail" },
  description: "Resolves with a failing query.",
  parse: (source) => ({ ...source, id: null }),
  resolve: async (blocks, context) => {
    await sql`select * from no_such_table`.execute(context.db);
    return blocks;
  },
  describe: () => "sqlfail",
};

const BLOCKS = [probeKind, boomKind, sqlFailKind];

async function open(blocks: readonly BlockKind[] | null = BLOCKS) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const module = blocks ? withNeeds(docsModule, { blocks }) : docsModule;
  const svc = await Scaffold.open({ modules: [taskerModule, module as typeof docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  resolveCalls = [];
  return svc;
}

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ScaffoldError);
  expect(err.code).toBe(code);
  expect(err.hint).toBeTruthy();
  return err as ScaffoldError;
}

const fence = (body: string, word = "probe") => ["```" + word, body, "```"].join("\n");

describe("findBlocks", () => {
  const registry = new BlockKindRegistry(BLOCKS);

  it("finds registered fences, in lists and quotes too, with their offsets and lines", () => {
    const md = [
      "Intro.", // 1
      "",
      fence("id: top\nvalue: 1"), // 3-6
      "",
      "> " + fence("id: quoted").split("\n").join("\n> "), // 8-10
      "",
      "- item", // 12
      "",
      "  " + fence("id: listed").split("\n").join("\n  "), // 14-16
      "",
      "```PROBE extra words", // 18
      "id: upper",
      "```",
    ].join("\n");
    const found = findBlocks(md, registry);
    expect(found.map((b) => [b.id, b.line, b.info])).toEqual([
      ["top", 3, ""],
      ["quoted", 8, ""],
      ["listed", 14, ""],
      ["upper", 18, "extra words"],
    ]);
    for (const b of found) expect(md.slice(b.offset).split("\n", 1)[0]).toMatch(/```probe/i);
    expect(found[0]!.body).toBe("id: top\nvalue: 1");
  });

  it("ignores other fences, indented code, code spans and a fence wrapped in a longer fence", () => {
    const md = [
      "```ts",
      "id: ts",
      "```",
      "",
      "    ```probe",
      "    id: indented",
      "    ```",
      "",
      "Inline ````probe id: span```` here.",
      "",
      "````",
      fence("id: example"),
      "````",
      "",
      "~~~probe",
      "id: tilde",
      "~~~",
    ].join("\n");
    expect(findBlocks(md, registry).map((b) => b.id)).toEqual(["tilde"]);
  });

  it("places a nested block after an example of its fence in earlier code in the same container", () => {
    const md = [
      "- item", // 1
      "",
      "  ````md", // 3
      "  " + fence("id: example").split("\n").join("\n  "),
      "  ````",
      "",
      "  Inline `` ```probe `` too.", // 9
      "",
      "  " + fence("id: real").split("\n").join("\n  "), // 11
    ].join("\n");
    const found = findBlocks(md, registry);
    expect(found.map((b) => [b.id, b.line])).toEqual([["real", 11]]);
    expect(md.slice(found[0]!.offset).startsWith("```probe\n  id: real")).toBe(true);
  });

  it("maps offsets back through CRLF line breaks", () => {
    const md = ["# A", "", "text", "", fence("id: crlf"), ""].join("\r\n");
    const [b] = findBlocks(md, registry);
    expect(b!.line).toBe(5);
    expect(md.slice(b!.offset, b!.offset + 8)).toBe("```probe");
  });

  it("keeps a parse error on the block, and finds nothing without kinds", () => {
    const [b] = findBlocks(fence("not a pair"), registry);
    expect(b!.error).toMatchObject({ code: "VALIDATION" });
    expect(findBlocks(fence("id: x"), new BlockKindRegistry([]))).toEqual([]);
  });

  it("refuses bad and duplicate kinds", () => {
    expect(() => new BlockKindRegistry([probeKind, probeKind])).toThrow(ScaffoldError);
    expect(() => new BlockKindRegistry([probeKind, { ...boomKind, match: { fence: "probe" } }])).toThrow(/both match/);
    expect(() => new BlockKindRegistry([{ ...probeKind, name: "Probe" }])).toThrow(ScaffoldError);
  });
});

describe("blocks on save", () => {
  const page = (blockBody: string) => ["# Intro", "", "Text.", "", "## Work", "", fence(blockBody), ""].join("\n");

  it("refuses a block with a bad key, naming its line and section, with the valid keys", async () => {
    const svc = await open();
    const err = await rejects(svc.services.docs.createDoc({ collection: "arch", title: "P", content: page("id: a\ncolour: red") }), "VALIDATION");
    expect(err.message).toContain("probe block at line 7 (section #work)");
    expect(err.message).toContain('Unknown key "colour"');
    expect(err.hint).toContain("id, value, fail");
  });

  it("refuses a block that doesn't parse, and blocks sharing an id", async () => {
    const svc = await open();
    const parse = await rejects(svc.services.docs.createDoc({ collection: "arch", title: "P", content: page("oops") }), "VALIDATION");
    expect(parse.message).toContain("isn't a key: value line");
    const dup = await rejects(svc.services.docs.createDoc({ collection: "arch", title: "P", content: `${fence("id: x")}\n\n${page("id: x")}` }), "VALIDATION");
    expect(dup.message).toMatch(/line 1 and .*line 11 \(section #work\) both have id "x"/);
  });

  it("checks blocks on update_doc's content, append and section edits", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "P", content: page("id: a\nvalue: 1") });
    await rejects(svc.services.docs.updateDoc({ doc: doc.uri, append: fence("bad: 1") }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: doc.uri, section: "work", section_content: `## Work\n\n${fence("id: a\nbad: 2")}` }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: doc.uri, append: fence("id: a") }), "VALIDATION");
    const ok = await svc.services.docs.updateDoc({ doc: doc.uri, append: fence("id: b\nvalue: 2") });
    expect(ok.version).toBe(2);
  });

  it("only checks blocks the write adds or changes", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "P", content: "# Intro\n" });
    // A block saved before it stopped validating (written straight to the table here).
    const stored = page("id: old\ncolour: red");
    await svc.db.updateTable("docs" as never).set({ content: stored } as never).where("id" as never, "=", doc.id as never).execute();
    const edited = await svc.services.docs.updateDoc({ doc: doc.uri, append: "More text." });
    expect(edited.content).toContain("colour: red");
    // It is still read (the probe kind doesn't re-check it on read).
    const read = await svc.services.docs.getDoc(doc.uri);
    expect((read.blocks as BlockDTO[]).map((b) => [b.id, b.section])).toEqual([["old", "work"]]);
  });

  it("saves a write whose reply's block resolution fails in SQL, with the error in place", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "P", content: fence("", "sqlfail") });
    expect((doc.blocks as BlockDTO[])[0]!.error).toBeDefined();
    const updated = await svc.services.docs.updateDoc({ doc: doc.uri, append: "More." });
    expect(updated.version).toBe(2);
    expect((updated.blocks as BlockDTO[])[0]!.error).toBeDefined();
    const read = await svc.services.docs.getDoc(doc.uri);
    expect(read.version).toBe(2);
    expect(read.content).toContain("More.");
    const activity = await svc.services.activity.getActivity({ subject: doc.stable_uri });
    expect(JSON.stringify(activity)).toContain("doc_updated");
  });

  it("keeps blocks as plain text without block kinds", async () => {
    const svc = await open(null);
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "P", content: page("colour: red") });
    expect((await svc.services.docs.getDoc(doc.uri)).blocks).toBeUndefined();
  });
});

describe("get_doc with blocks", () => {
  const CONTENT = [
    fence("id: before\nvalue: zero"), // lines 1-4
    "",
    "# Plan", // 6
    "",
    fence("id: one\nvalue: first"), // 8
    "",
    "## Detail", // 13
    "",
    fence("id: two\nvalue: second"), // 15
    "",
    fence("id: gone\nfail: ghost"), // 20
    "",
    fence("", "boom"), // 25
    "",
  ].join("\n");

  it("lists blocks under their sections in the outline, and resolves all of them, batched", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "Page", content: CONTENT });
    resolveCalls = [];
    const read = await svc.services.docs.getDoc(doc.uri);
    const outline = read.outline as OutlineEntry[];
    expect(outline[0]!.blocks).toEqual([{ id: "one", kind: "probe", summary: "probe: first" }]);
    expect(outline[1]!.blocks).toEqual([
      { id: "two", kind: "probe", summary: "probe: second" },
      { id: "gone", kind: "probe", summary: "probe: error: Nothing called ghost." },
      { id: null, kind: "boom", summary: "boom: error: Boom." },
    ]);
    const blocks = read.blocks as BlockDTO[];
    expect(blocks.map((b) => [b.id, b.section, b.line])).toEqual([
      ["before", null, 1],
      ["one", "plan", 8],
      ["two", "detail", 15],
      ["gone", "detail", 20],
      [null, "detail", 25],
    ]);
    expect(blocks[1]).toMatchObject({ kind: "probe", value: "first", page: doc.uri });
    expect(blocks[3]!.error).toEqual({ code: "NOT_FOUND", message: "Nothing called ghost.", hint: "Name something that exists." });
    expect(blocks[4]!.error).toEqual({ code: "CONFLICT", message: "Boom.", hint: "Try again." });
    // One resolve call for the page's four probe blocks.
    expect(resolveCalls).toEqual([4]);
  });

  it("reads a section with only its blocks, subsections included", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "Page", content: CONTENT });
    const plan = await svc.services.docs.getDoc(doc.uri, undefined, { section: "plan" });
    expect((plan.blocks as BlockDTO[]).map((b) => b.id)).toEqual(["one", "two", "gone", null]);
    const detail = await svc.services.docs.getDoc(doc.uri, undefined, { section: "detail" });
    expect((detail.blocks as BlockDTO[]).map((b) => b.id)).toEqual(["two", "gone", null]);
    const full = await svc.services.docs.getDoc(doc.uri, undefined, { full: true });
    expect((full.blocks as BlockDTO[]).length).toBe(5);
  });

  it("with blocks: false, shows only what parsing knows and resolves nothing", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "Page", content: CONTENT });
    resolveCalls = [];
    const read = await svc.services.docs.getDoc(doc.uri, undefined, { blocks: false });
    expect(resolveCalls).toEqual([]);
    expect((read.outline as OutlineEntry[])[0]!.blocks).toEqual([{ id: "one", kind: "probe", summary: "probe: first (unresolved)" }]);
    const blocks = read.blocks as BlockDTO[];
    expect(blocks[1]).toEqual({ id: "one", kind: "probe", section: "plan", line: 8, written: { id: "one", value: "first" } });
    expect(blocks[3]!.error).toBeUndefined();
  });

  it("reads the section holding a #block= link, and checks block links in the registry", async () => {
    const svc = await open();
    const doc = await svc.services.docs.createDoc({ collection: "arch", title: "Page", content: CONTENT });
    const read = await svc.services.docs.getDoc(`${doc.uri}#block=two`);
    expect((read.section as SectionDTO).slug).toBe("detail");
    expect((read.blocks as BlockDTO[]).map((b) => b.id)).toEqual(["two", "gone", null]);
    // A block before the first heading reads the page as a whole.
    expect((await svc.services.docs.getDoc(`${doc.uri}#block=before`)).outline).toBeDefined();
    const missing = await rejects(svc.services.docs.getDoc(`${doc.uri}#block=nope`), "NOT_FOUND");
    expect(missing.hint).toContain('"two"');
    await rejects(svc.services.docs.getDoc(`${doc.uri}#block=two`, undefined, { full: true }), "VALIDATION");

    const described = await svc.services.links.describe([`${doc.uri}#block=two`, `${doc.uri}#block=nope`]);
    expect(described.get(`${doc.uri}#block=two`)).toMatchObject({ exists: true, kind: "doc-block", readable: `${doc.uri}#block=two` });
    expect(described.get(`${doc.uri}#block=nope`)!.exists).toBe(false);
  });
});
