// DOCS-18: diagrams a page owns (docs/suite/docs.md §10.4), on Postgres (a fresh schema per test):
// create_diagram with `page`, the diagram block kind in get_doc, tree hiding, the cascade with the
// page, the refusals on an owned diagram, deleting an unused one, and search_docs over owned diagrams.
import { DocsContentPort, docsModule } from "@scaffold/docs-core";
import { Scaffold, ScaffoldError, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { diagramBlockKinds, diagramDocKinds, diagramModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** The server's composition, trimmed to what page diagrams need. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(docsModule, { kinds: diagramDocKinds, blocks: diagramBlockKinds }), withNeeds(diagramModule, { docs: new DocsContentPort() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  const page = await svc.services.docs.createDoc({ collection: "arch", title: "Auth design", content: "# Auth design\n\n## Flow\n\nHow tokens move." });
  return { svc, page };
}

type Svc = Awaited<ReturnType<typeof open>>["svc"];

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

const nodes = [
  { id: "api", label: "API gateway", description: "Checks every bearer token." },
  { id: "store", label: "Token store", kind: "database" },
];
const edges = [{ id: "api-store", from: "api", to: "store", label: "looks up" }];

function draw(svc: Svc, page: string, extra: Record<string, unknown> = {}) {
  return svc.services.diagrams.createDiagram({ page, title: "Token flow", nodes, edges, ...extra }, svc.services.docs);
}

describe("create_diagram with page", () => {
  it("creates the diagram owned by the page, appends its embed and logs one entry", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri, { expected_version: page.version });
    expect(created).toMatchObject({ uri: "doc://arch/auth-design-token-flow", title: "Token flow", version: 1, owner: "doc://arch/auth-design", embedded: true, page_version: page.version + 1 });
    expect(created.embed).toBe(`![Token flow](${created.stable_uri})`);

    const read = await svc.services.docs.getDoc(page.uri, undefined, { full: true });
    expect(read.version).toBe(page.version + 1);
    expect(read.content).toBe(`# Auth design\n\n## Flow\n\nHow tokens move.\n\n${created.embed}`);
    expect(read.diagrams).toEqual([{ uri: created.uri, stable_uri: created.stable_uri, title: "Token flow", used: true }]);

    const diagram = await svc.services.docs.getDoc(created.uri);
    expect(diagram).toMatchObject({ kind: "diagram", parent: "doc://arch/auth-design", owner: "doc://arch/auth-design" });
    // get_diagram and #node= links work as for any diagram.
    expect(await svc.services.diagrams.getDiagram({ doc: `${created.uri}#node=api` })).toContain("API gateway");
    const links = await svc.services.links.describe([`${created.stable_uri}#node=api`]);
    expect(links.get(`${created.stable_uri}#node=api`)).toMatchObject({ exists: true, title: "API gateway" });

    const log = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    const mine = log.entries.filter((e) => e.subject === created.stable_uri || (e.subject === page.stable_uri && e.action !== "doc_created"));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ action: "doc_created", summary: "elly added diagram arch/auth-design-token-flow (Token flow) to page arch/auth-design" });
  });

  it("with embed: false leaves the page as it was; a second one with the same title gets -2", async () => {
    const { svc, page } = await open();
    const first = await draw(svc, page.uri, { embed: false });
    expect(first).toMatchObject({ embedded: false, page_version: page.version });
    expect((await svc.services.docs.getDoc(page.uri)).version).toBe(page.version);
    const second = await draw(svc, page.id);
    expect(second.uri).toBe("doc://arch/auth-design-token-flow-2");
    const read = await svc.services.docs.getDoc(page.uri);
    expect(read.diagrams).toEqual([
      expect.objectContaining({ uri: first.uri, used: false }),
      expect.objectContaining({ uri: second.uri, used: true }),
    ]);
  });

  it("refuses a stale page version, collection/parent/slug with page, a non-page and an archived page, creating nothing", async () => {
    const { svc, page } = await open();
    await rejects(draw(svc, page.uri, { expected_version: page.version + 5 }), "CONFLICT");
    await rejects(draw(svc, page.uri, { collection: "arch" }), "VALIDATION");
    await rejects(draw(svc, page.uri, { slug: "mine" }), "VALIDATION");
    await rejects(svc.services.diagrams.createDiagram({ title: "No home" }, svc.services.docs), "VALIDATION");
    await rejects(svc.services.diagrams.createDiagram({ collection: "arch", title: "X", embed: false }, svc.services.docs), "VALIDATION");
    const standalone = await svc.services.diagrams.createDiagram({ collection: "arch", title: "System" }, svc.services.docs);
    expect(standalone.owner).toBeNull();
    await rejects(draw(svc, standalone.uri), "VALIDATION");
    await svc.services.docs.updateDoc({ doc: page.uri, archived: true });
    await rejects(draw(svc, page.uri), "VALIDATION");
    const tree = await svc.services.docs.listTree({ collection: "arch", include_archived: true });
    expect(tree.docs.map((d) => d.slug).sort()).toEqual(["auth-design", "system"]);
    expect(await svc.db.selectFrom("docs").select("id").where("owner_id", "is not", null).execute()).toEqual([]);
  });
});

describe("a page's diagrams in get_doc", () => {
  it("resolves each embedded diagram as a block under its section, numbering a repeat", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri);
    const standalone = await svc.services.diagrams.createDiagram({ collection: "arch", title: "System", nodes: [{ id: "web", label: "Web" }] }, svc.services.docs);
    await svc.services.docs.updateDoc({ doc: page.uri, append: `See also ![System](${standalone.uri}) and again ![Again](${created.stable_uri}#node=api).` });
    const read = await svc.services.docs.getDoc(page.uri);
    const blocks = read.blocks as any[];
    expect(blocks.map((b) => [b.kind, b.id, b.section])).toEqual([
      ["diagram", created.stable_uri.split("/").pop(), "flow"],
      ["diagram", "system", "flow"],
      ["diagram", `${created.stable_uri.split("/").pop()}-2`, "flow"],
    ]);
    expect(blocks[0]).toMatchObject({ uri: created.uri, title: "Token flow", owned: true, nodes: 2, edges: 1, groups: 0 });
    expect(blocks[0].outline).toContain("api -> store : looks up");
    expect(blocks[1]).toMatchObject({ uri: standalone.uri, owned: false, nodes: 1 });
    expect(blocks[2]).toMatchObject({ node: "api", node_label: "API gateway" });
    const flow = (read.outline as any[]).find((o) => o.slug === "flow");
    expect(flow.blocks[0].summary).toBe(`diagram: Token flow (${created.uri}), 2 nodes, 1 edge`);
    expect((read.embeds as any[]).find((e) => e.uri === created.uri)).toMatchObject({ owner: page.uri });

    // blocks: false shows only what parsing knows; #block= reads the section holding the block.
    const cheap = await svc.services.docs.getDoc(page.uri, undefined, { blocks: false });
    expect((cheap.blocks as any[])[0]).toEqual({ id: blocks[0].id, kind: "diagram", section: "flow", line: 7, uri: created.stable_uri });
    const section = await svc.services.docs.getDoc(`${page.uri}#block=${blocks[1].id}`);
    expect((section.section as any).slug).toBe("flow");
  });

  it("numbers a repeated embed past ids other blocks already have", async () => {
    const { svc, page } = await open();
    await svc.services.diagrams.createDiagram({ collection: "arch", title: "Flow" }, svc.services.docs);
    await svc.services.diagrams.createDiagram({ collection: "arch", title: "Flow" }, svc.services.docs);
    // doc://arch/flow twice and doc://arch/flow-2 once: the repeat can't take "flow-2".
    await svc.services.docs.updateDoc({ doc: page.uri, append: "![A](doc://arch/flow) ![B](doc://arch/flow) ![C](doc://arch/flow-2)" });
    const read = await svc.services.docs.getDoc(page.uri);
    expect((read.blocks as any[]).map((b) => b.id)).toEqual(["flow", "flow-3", "flow-2"]);
    expect((read.blocks as any[]).map((b) => b.uri)).toEqual(["doc://arch/flow", "doc://arch/flow", "doc://arch/flow-2"]);
  });

  it("doesn't make a block of an embedded markdown page", async () => {
    const { svc, page } = await open();
    const other = await svc.services.docs.createDoc({ collection: "arch", title: "Other" });
    await svc.services.docs.updateDoc({ doc: page.uri, append: `![Other](${other.uri})` });
    const read = await svc.services.docs.getDoc(page.uri);
    expect(read.blocks).toBeUndefined();
    expect(read.embeds).toEqual([{ uri: other.uri, kind: "markdown", title: "Other" }]);
  });
});

describe("the tree and the cascade", () => {
  it("leaves owned diagrams out of the tree and its child counts", async () => {
    const { svc, page } = await open();
    await draw(svc, page.uri);
    await svc.services.docs.createDoc({ collection: "arch", title: "Child", parent: page.uri });
    const tree = await svc.services.docs.listTree({ collection: "arch" });
    expect(tree.docs).toHaveLength(1);
    expect(tree.docs[0]).toMatchObject({ slug: "auth-design", child_count: 1 });
    expect(tree.docs[0]!.children.map((c) => c.slug)).toEqual(["child"]);
  });

  it("archives, restores and deletes owned diagrams with their page", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri);
    await svc.services.docs.updateDoc({ doc: page.uri, archived: true });
    // Hidden with the page's subtree, never archived on its own.
    expect((await svc.services.docs.getDoc(created.uri)).archived).toBeUndefined();
    expect((await svc.services.docSearch.searchDocs({ query: "gateway" })).results).toEqual([]);
    expect((await svc.services.docSearch.searchDocs({ query: "gateway", include_archived: true })).results).toHaveLength(1);
    await svc.services.docs.updateDoc({ doc: page.uri, archived: false });
    expect((await svc.services.docSearch.searchDocs({ query: "gateway" })).results).toHaveLength(1);

    await svc.services.docs.updateDoc({ doc: page.uri, archived: true });
    const result = await svc.services.docs.delete({ doc: page.uri });
    expect(result.descendants.map((d) => d.uri)).toEqual([created.uri]);
    await rejects(svc.services.docs.getDoc(created.uri), "NOT_FOUND");
  });

  it("refuses to archive or move an owned diagram, or to put a doc under it, until it is detached", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri);
    const d = svc.services.docs;
    const err = await rejects(d.updateDoc({ doc: created.uri, archived: true }), "VALIDATION");
    expect(err.hint).toContain("owner: null");
    expect(err.message).toContain("doc://arch/auth-design");
    await rejects(d.updateDoc({ doc: created.uri, parent: null }), "VALIDATION");
    await rejects(d.updateDoc({ doc: created.uri, position: 1 }), "VALIDATION");
    await rejects(d.createDoc({ collection: "arch", title: "Under", parent: created.uri }), "VALIDATION");
    await rejects(svc.services.diagrams.createDiagram({ collection: "arch", title: "Under", parent: created.uri }, d), "VALIDATION");
    const other = await d.createDoc({ collection: "arch", title: "Other" });
    await rejects(d.updateDoc({ doc: other.uri, parent: created.uri }), "VALIDATION");
    // Title and content edits are fine.
    await d.updateDoc({ doc: created.uri, title: "Token flow v2" });

    const detached = await d.updateDoc({ doc: created.uri, owner: null });
    expect(detached.owner).toBeUndefined();
    expect(detached.parent).toBe(page.uri);
    const tree = await d.listTree({ collection: "arch" });
    expect(tree.docs.find((n) => n.slug === "auth-design")!.children.map((c) => c.slug)).toEqual(["auth-design-token-flow"]);
    expect((await d.getDoc(page.uri)).diagrams).toBeUndefined();
    const log = await svc.services.activity.getActivity({ subject: created.stable_uri });
    expect(log.entries.find((e) => e.action === "doc_updated" && e.changes?.owner)?.changes?.owner).toEqual([page.uri, null]);
    await d.updateDoc({ doc: created.uri, parent: null, archived: true });
  });

  it("deletes an owned diagram alone only once the page no longer embeds it, for a member too", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri);
    const { token } = await svc.services.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    const err = await rejects(bob.services.docs.delete({ doc: created.uri }), "VALIDATION");
    expect(err.hint).toContain("Remove its embed");
    const read = await svc.services.docs.getDoc(page.uri, undefined, { full: true });
    await svc.services.docs.updateDoc({ doc: page.uri, content: (read.content as string).replace(created.embed!, "") });
    expect((await svc.services.docs.getDoc(page.uri)).diagrams).toEqual([expect.objectContaining({ uri: created.uri, used: false })]);
    const result = await bob.services.docs.delete({ doc: created.uri });
    expect(result).toEqual({ deleted: expect.objectContaining({ uri: created.uri }), descendants: [] });
    expect((await svc.services.docs.getDoc(page.uri)).diagrams).toBeUndefined();
    const log = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(log.entries.some((e) => e.summary === "bob deleted doc arch/auth-design-token-flow (Token flow) from page arch/auth-design")).toBe(true);
    // A member still can't delete a standalone doc.
    await svc.services.docs.updateDoc({ doc: page.uri, archived: true });
    await rejects(bob.services.docs.delete({ doc: page.uri }), "FORBIDDEN");
  });
});

describe("search_docs over owned diagrams", () => {
  it("finds the page by its diagram's labels, naming the block's section; never the diagram alone", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri);
    const { results } = await svc.services.docSearch.searchDocs({ query: "bearer token" });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ uri: page.uri, section: { slug: "flow" }, block: created.stable_uri.split("/").pop(), diagram: created.uri });
    expect(results[0]!.snippet).toContain("bearer token");
    // Words split between the page's title and the diagram match; layout keys never do.
    expect((await svc.services.docSearch.searchDocs({ query: "auth store" })).results.map((r) => r.uri)).toEqual([page.uri]);
    expect((await svc.services.docSearch.searchDocs({ query: "layout" })).results).toEqual([]);
    // A page matching on its own is one hit, its own match.
    const own = await svc.services.docSearch.searchDocs({ query: "tokens" });
    expect(own.results).toHaveLength(1);
    expect(own.results[0]!.block).toBeUndefined();
    // Owned diagrams aren't hits of their own, even by title; standalone ones still are.
    await svc.services.diagrams.createDiagram({ collection: "arch", title: "Token flow overview" }, svc.services.docs);
    expect((await svc.services.docSearch.searchDocs({ query: "overview" })).results.map((r) => r.uri)).toEqual(["doc://arch/token-flow-overview"]);
  });

  it("says there may be more when the prefilter read its limit, even if few of those rows were confirmed", async () => {
    const { svc, page } = await open();
    const created = await draw(svc, page.uri);
    const row = await svc.db.selectFrom("docs").selectAll().where("id", "=", created.stable_uri.split("/").pop()!).executeTakeFirstOrThrow();
    // 1,001 more owned diagrams whose JSON holds "label" (a key) but whose text doesn't.
    const copies = Array.from({ length: 1001 }, (_, i) => ({ ...row, id: `doc_copy${String(i).padStart(10, "0")}`, slug: `copy-${i}` }));
    for (let i = 0; i < copies.length; i += 200) await svc.db.insertInto("docs").values(copies.slice(i, i + 200)).execute();
    const found = await svc.services.docSearch.searchDocs({ query: "label" });
    expect(found.results).toEqual([]);
    expect(found.more).toBe(true);
  });
});
