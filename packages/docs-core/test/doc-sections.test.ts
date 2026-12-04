// DOCS-5: reading docs by outline and section, editing one section, and search_docs, on in-memory
// SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { docsModule, markdownKind, type DocDTO, type DocKind, type DocView, type OutlineEntry, type SectionDTO } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open(module: typeof docsModule | ReturnType<typeof withNeeds> = docsModule) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, module as typeof docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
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

/** A page with the markdown that trips naive heading parsers. */
const TRICKY = [
  "Intro before any heading.",
  "",
  "Setup",
  "=====",
  "",
  "```bash",
  "# install (a shell comment, not a heading)",
  "npm ci",
  "```",
  "",
  "## Notes",
  "First notes.",
  "",
  "## Notes",
  "Second notes.",
  "",
  "Deploy",
  "======",
  "",
  "~~~",
  "## not a heading either",
  "~~~",
  "Ship it.",
  "",
].join("\n");

const outlineOf = (doc: DocDTO) => (doc.outline as OutlineEntry[]).map((o) => [o.slug, o.level]);

describe("docs by outline and section", () => {
  it("returns the outline of tricky markdown, and the content while the page is short", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Runbook", content: TRICKY });
    expect(outlineOf(page)).toEqual([
      ["setup", 1],
      ["notes", 2],
      ["notes-2", 2],
      ["deploy", 1],
    ]);
    expect(page.content).toBe(TRICKY);
    expect(page.size).toBe(TRICKY.length);
    const read = await svc.services.docs.getDoc("doc://arch/runbook");
    expect(read.content).toBe(TRICKY);
    expect((read.outline as OutlineEntry[])[0]).toEqual({ slug: "setup", title: "Setup", level: 1, size: TRICKY.indexOf("Deploy") - TRICKY.indexOf("Setup") });
  });

  it("leaves the content of a long page out unless asked, and reads one section", async () => {
    const svc = await open();
    const long = `# Big\n\n${"word ".repeat(2000)}\n\n## Tail\n\nThe end.\n`;
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Big", content: long });
    expect(page.content).toBeUndefined();
    expect(page.content_omitted).toContain("section");
    expect(outlineOf(page)).toEqual([
      ["big", 1],
      ["tail", 2],
    ]);
    expect((await svc.services.docs.getDoc(page.uri, undefined, { full: true })).content).toBe(long);
    const tail = (await svc.services.docs.getDoc(page.uri, undefined, { section: "Tail" })).section as SectionDTO;
    expect(tail).toEqual({ slug: "tail", title: "Tail", level: 2, size: "## Tail\n\nThe end.\n".length, content: "## Tail\n\nThe end.\n" });
    // A link's #fragment reads the same section; the HTTP route passes `collection` and the slug.
    expect((await svc.services.docs.getDoc(`${page.uri}#tail`)).section).toEqual(tail);
    expect((await svc.services.docs.getDoc(`${page.stable_uri}#TAIL`)).section).toEqual(tail);
    expect((await svc.services.docs.getDoc("big", "arch", { section: "tail" })).section).toEqual(tail);
    const missing = await rejects(svc.services.docs.getDoc(page.uri, undefined, { section: "head" }), "NOT_FOUND");
    expect(missing.hint).toContain('"big", "tail"');
    await rejects(svc.services.docs.getDoc(page.uri, undefined, { section: "tail", full: true }), "VALIDATION");
    await rejects(svc.services.docs.getDoc(`${page.uri}#tail`, undefined, { section: "big" }), "VALIDATION");
  });

  it("reads and replaces one section of tricky markdown under expected_version", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Runbook", content: TRICKY });
    const second = (await svc.services.docs.getDoc(page.uri, undefined, { section: "notes-2" })).section as SectionDTO;
    expect(second.content).toBe("## Notes\nSecond notes.\n\n");
    const edited = await svc.services.docs.updateDoc({ doc: page.uri, section: "notes-2", section_content: "## Notes\nSecond notes, revised.", expected_version: 1 });
    expect(edited.version).toBe(2);
    expect(edited.content).toBe(TRICKY.replace("Second notes.", "Second notes, revised."));
    // The setext section holds its subsections and the fenced "#" lines; replacing it keeps what follows.
    const setup = (await svc.services.docs.getDoc(page.uri, undefined, { section: "setup" })).section as SectionDTO;
    expect(setup.content.startsWith("Setup\n=====\n")).toBe(true);
    expect(setup.content).toContain("# install");
    expect(setup.content).not.toContain("Deploy");
    const replaced = await svc.services.docs.updateDoc({ doc: page.uri, section: "setup", section_content: "## Setup\n\nRun `make`.", expected_version: 2 });
    expect(replaced.content).toBe(`Intro before any heading.\n\n## Setup\n\nRun \`make\`.\n\n${TRICKY.slice(TRICKY.indexOf("Deploy"))}`);
    expect(outlineOf(replaced)).toEqual([
      ["setup", 2],
      ["deploy", 1],
    ]);
    // Stale version, unknown section, and mixing with other content edits are refused.
    await rejects(svc.services.docs.updateDoc({ doc: page.uri, section: "deploy", section_content: "## Deploy\n", expected_version: 2 }), "CONFLICT");
    const unknown = await rejects(svc.services.docs.updateDoc({ doc: page.uri, section: "notes", section_content: "x" }), "NOT_FOUND");
    expect(unknown.hint).toContain('"setup", "deploy"');
    await rejects(svc.services.docs.updateDoc({ doc: page.uri, section: "deploy", section_content: "x", append: "y" }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: page.uri, section: "deploy" }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: page.uri, section_content: "x" }), "VALIDATION");
    // Removing a section, and an edit that changes nothing, which bumps and logs nothing.
    const removed = await svc.services.docs.updateDoc({ doc: page.uri, section: "deploy", section_content: "" });
    expect(removed.content).toBe("Intro before any heading.\n\n## Setup\n\nRun `make`.\n\n");
    const same = await svc.services.docs.updateDoc({ doc: page.uri, section: "setup", section_content: "## Setup\n\nRun `make`." });
    expect(same.version).toBe(removed.version);
    const log = await svc.services.activity.getActivity({ subject: page.stable_uri });
    expect(log.entries.filter((e) => e.action === "doc_updated")).toHaveLength(3);
    expect(JSON.stringify(log.entries)).not.toContain("revised");
  });

  it("doesn't lose a section edit to a concurrent write", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Race", content: "# A\na\n# B\nb\n" });
    const results = await Promise.allSettled([
      svc.services.docs.updateDoc({ doc: page.uri, section: "a", section_content: "# A\nA!" }),
      svc.services.docs.updateDoc({ doc: page.uri, section: "b", section_content: "# B\nB!" }),
    ]);
    const final = await svc.services.docs.getDoc(page.uri);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    // Either both applied one after the other, or the loser got CONFLICT; never one silently overwritten.
    if (ok === 2) expect(final.content).toBe("# A\nA!\n# B\nB!\n");
    else {
      expect(ok).toBe(1);
      expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.code).toBe("CONFLICT");
      expect(final.version).toBe(2);
    }
  });

  it("refuses sections on docs whose kind has none", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "P" });
    // A file doc can't be created yet; fake one by changing the stored kind.
    await sql`update docs set kind = 'file', content = null where id = ${page.id}`.execute(svc.db);
    await rejects(svc.services.docs.getDoc(page.uri, undefined, { section: "x" }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: page.uri, section: "x", section_content: "y" }), "VALIDATION");
  });
});

describe("search_docs", () => {
  async function seeded() {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "ops", name: "Operations" });
    const runbook = await svc.services.docs.createDoc({ collection: "ops", title: "Runbook", content: TRICKY });
    const deploy = await svc.services.docs.createDoc({ collection: "arch", title: "Deploy pipeline", content: "# Stages\n\nBuild, test, ship." });
    const parent = await svc.services.docs.createDoc({ collection: "arch", title: "Old" });
    const child = await svc.services.docs.createDoc({ collection: "arch", title: "Old deploy notes", parent: parent.slug, content: "deploy by hand" });
    const pct = await svc.services.docs.createDoc({ collection: "arch", title: "Budget", content: "## Costs\n\nWe spend 100% of it on under_score things." });
    return { svc, runbook, deploy, parent, child, pct };
  }

  it("finds docs by title and content, case-insensitively, title matches first, with the section and a snippet", async () => {
    const { svc, runbook, deploy, child } = await seeded();
    const res = await svc.services.docSearch.searchDocs({ query: "DEPLOY" });
    // Title matches first (the most recently updated first), then content matches.
    expect(res.results.map((r) => r.uri)).toEqual([child.uri, deploy.uri, runbook.uri]);
    expect(res.more).toBe(false);
    expect(res.results[1]).toMatchObject({ title_match: true, collection: "arch", stable_uri: deploy.stable_uri, kind: "markdown", snippet: "# Stages Build, test, ship.", section: null });
    expect(res.results[2]).toMatchObject({ title_match: false, section: { slug: "deploy", title: "Deploy", uri: `${runbook.uri}#deploy` } });
    expect(res.results[2]!.snippet).toContain("Deploy");
    // Every word must match; the section is where the words occur together.
    const both = await svc.services.docSearch.searchDocs({ query: "second notes" });
    expect(both.results.map((r) => [r.uri, r.section?.slug, r.snippet])).toEqual([[runbook.uri, "notes-2", "…(a shell comment, not a heading) npm ci ``` ## Notes First notes. ## Notes Second notes. Deploy ====== ~~~ ## not a heading either ~~~ Ship it."]]);
    expect((await svc.services.docSearch.searchDocs({ query: "second missingword" })).results).toEqual([]);
    // The section found by search reads directly.
    expect(((await svc.services.docs.getDoc(both.results[0]!.section!.uri)).section as SectionDTO).content).toContain("Second notes.");
  });

  it("filters by collection, honours limit, and escapes like wildcards", async () => {
    const { svc, runbook, pct } = await seeded();
    expect((await svc.services.docSearch.searchDocs({ query: "deploy", collection: "OPS" })).results.map((r) => r.uri)).toEqual([runbook.uri]);
    const limited = await svc.services.docSearch.searchDocs({ query: "deploy", limit: 1 });
    expect([limited.results.length, limited.more]).toEqual([1, true]);
    expect((await svc.services.docSearch.searchDocs({ query: "100%" })).results.map((r) => r.uri)).toEqual([pct.uri]);
    expect((await svc.services.docSearch.searchDocs({ query: "%" })).results.map((r) => r.uri)).toEqual([pct.uri]);
    expect((await svc.services.docSearch.searchDocs({ query: "under_score" })).results.map((r) => r.uri)).toEqual([pct.uri]);
    // Unescaped, "t_s" would match "test" in the deploy page.
    expect((await svc.services.docSearch.searchDocs({ query: "t_s" })).results).toEqual([]);
    expect((await svc.services.docSearch.searchDocs({ query: "!" })).results).toEqual([]);
    await rejects(svc.services.docSearch.searchDocs({ query: "   " }), "VALIDATION");
    await rejects(svc.services.docSearch.searchDocs({ query: "x", collection: "nope" }), "NOT_FOUND");
  });

  it("leaves out archived docs, their subtrees and archived collections unless asked", async () => {
    const { svc, runbook, deploy, parent, child } = await seeded();
    await svc.services.docs.updateDoc({ doc: parent.uri, archived: true });
    await svc.services.collections.updateCollection({ collection: "ops", archived: true });
    expect((await svc.services.docSearch.searchDocs({ query: "deploy" })).results.map((r) => r.uri)).toEqual([deploy.uri]);
    const all = await svc.services.docSearch.searchDocs({ query: "deploy", include_archived: true });
    expect(all.results.map((r) => [r.uri, r.archived ?? false])).toEqual([
      [child.uri, true],
      [deploy.uri, false],
      [runbook.uri, true],
    ]);
    // Naming an archived collection searches it; only archived docs in it still need include_archived.
    expect((await svc.services.docSearch.searchDocs({ query: "deploy", collection: "ops" })).results.map((r) => r.uri)).toEqual([runbook.uri]);
  });

  it("reports more only when more docs matched than it returned", async () => {
    const svc = await open();
    const parent = await svc.services.docs.createDoc({ collection: "arch", title: "Archive" });
    await svc.services.docs.updateDoc({ doc: parent.uri, archived: true });
    const visible = await svc.services.docs.createDoc({ collection: "arch", title: "Needle visible" });
    // 999 more matches under the archived parent: 1000 matching rows, the scan's size, with one shown.
    const col = await svc.db.selectFrom("collections" as never).select("id" as never).executeTakeFirstOrThrow();
    const ts = new Date().toISOString();
    const rows = Array.from({ length: 999 }, (_, i) => ({
      id: `doc_needle${i}`, collection_id: (col as { id: string }).id, parent_id: parent.id, position: i, slug: `needle-${i}`, kind: "markdown",
      title: `Needle ${i}`, content: "", asset_id: null, version: 1, created_by: "elly", updated_by: "elly", created_at: ts, updated_at: ts, archived_at: null,
    }));
    for (let i = 0; i < rows.length; i += 100) await svc.db.insertInto("docs" as never).values(rows.slice(i, i + 100) as never).execute();
    const res = await svc.services.docSearch.searchDocs({ query: "needle" });
    expect(res.results.map((r) => r.uri)).toEqual([visible.uri]);
    expect(res.more).toBe(false);
    expect((await svc.services.docSearch.searchDocs({ query: "needle", include_archived: true, limit: 50 })).more).toBe(true);
  });
});

describe("sections and kinds from other modules", () => {
  /** A class-based kind with sections, whose methods use `this`, as another module might write one. */
  class NotesKind implements DocKind {
    readonly name = "notes";
    readonly viewer = "markdown";
    readonly description = "Notes.";
    readonly appendable = true;
    readonly creatable = true as const;
    private readonly inner = markdownKind;
    content(content: string | undefined) {
      return this.inner.content(content);
    }
    read(row: Parameters<DocKind["read"]>[0], view: DocView | undefined, context: Parameters<DocKind["read"]>[2]) {
      return this.inner.read(row, view, context);
    }
    replaceSection(content: string, section: string, replacement: string) {
      return this.inner.replaceSection!(content, section, replacement);
    }
  }
  /** A kind without sections whose links carry fragments, like a diagram's `#node=api`. */
  const boardKind: DocKind = {
    name: "board",
    viewer: "board",
    description: "A board.",
    appendable: false,
    creatable: true,
    content: (c) => c ?? "{}",
    read: (row) => ({ content: row.content }),
  };

  it("calls a class-based kind's replaceSection with its this", async () => {
    const svc = await open(withNeeds(docsModule, { kinds: [new NotesKind(), boardKind] }));
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "N", kind: "notes", content: "# A\na\n# B\nb\n" });
    const edited = await svc.services.docs.updateDoc({ doc: page.uri, section: "b", section_content: "# B\nnew" });
    expect(edited.content).toBe("# A\na\n# B\nnew\n");
  });

  it("reads a fragment as a section only on kinds with sections", async () => {
    const svc = await open(withNeeds(docsModule, { kinds: [boardKind] }));
    const board = await svc.services.docs.createDoc({ collection: "arch", title: "Board", kind: "board", content: '{"nodes":[]}' });
    const read = await svc.services.docs.getDoc(`${board.uri}#node=api`);
    expect(read).toMatchObject({ id: board.id, content: '{"nodes":[]}' });
    expect(read.section).toBeUndefined();
    // An explicit `section` on such a kind is still refused.
    await rejects(svc.services.docs.getDoc(board.uri, undefined, { section: "x" }), "VALIDATION");
  });

  it("refuses an empty fragment, and compares a fragment and section as slugs", async () => {
    const svc = await open();
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Page", content: "# Tail\nt\n" });
    const empty = await rejects(svc.services.docs.getDoc(`${page.uri}#`), "VALIDATION");
    expect(empty.hint).toContain("doc://KEY/SLUG");
    expect(((await svc.services.docs.getDoc(`${page.uri}#Tail`, undefined, { section: "#tail" })).section as SectionDTO).slug).toBe("tail");
  });
});
