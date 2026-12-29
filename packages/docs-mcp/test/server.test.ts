// DOCS-1: Docs' MCP module composed after Tasker's, as the server's /mcp composes it.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { docsModule } from "@scaffold/docs-core";
import { Scaffold } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DOCS_INSTRUCTIONS, docsMcp } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

// A data dir of the test's own, so its files don't mix with other tests' (docs.md §3).
let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-docs-mcp-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function connect() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "tester", kind: "agent" } });
  cleanups.push(() => svc.close());
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await (await createMcpServer(svc, [taskerMcp, docsMcp])).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  cleanups.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    return { isError: !!res.isError, data: JSON.parse((res.content as { text: string }[])[0]!.text) };
  };
  return { svc, client, call };
}

describe("docs over MCP", () => {
  it("lists Docs' tools after Tasker's, and its instructions section last", async () => {
    const { client } = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names.slice(-13)).toEqual(["list_docs", "get_doc", "create_doc", "update_doc", "delete_doc", "search_docs", "create_collection", "update_collection", "create_asset", "request_upload", "attach", "detach", "list_attachments"]);
    expect(client.getInstructions()!.endsWith(DOCS_INSTRUCTIONS)).toBe(true);
  });

  it("attaches and detaches docs on tasks, with hints on errors", async () => {
    const { call } = await connect();
    await call("create_space", { name: "Website", key: "WEB" });
    await call("create_tasks", { space: "WEB", tasks: [{ title: "Login page" }] });
    await call("create_collection", { key: "arch", name: "Architecture" });
    await call("create_doc", { collection: "arch", title: "Overview" });
    const attached = await call("attach", { subject: "WEB-1", target: "doc://arch/overview", note: "design" });
    expect(attached).toMatchObject({ isError: false, data: { subject: "task://WEB-1", uri: "doc://arch/overview", note: "design" } });
    const missing = await call("attach", { subject: "WEB-1", target: "doc://arch/nope" });
    expect(missing).toMatchObject({ isError: true, data: { error: "NOT_FOUND", hint: expect.any(String) } });
    expect(await call("detach", { subject: "WEB-1", target: "doc://arch/overview" })).toMatchObject({ isError: false, data: { detached: { id: attached.data.id } } });
  });

  it("attaches, lists and detaches docs on a milestone by its list:// link (SCAFF-9)", async () => {
    const { call } = await connect();
    await call("create_space", { name: "Website", key: "WEB" });
    await call("create_list", { space: "WEB", name: "Beta", milestone: true });
    await call("create_collection", { key: "arch", name: "Architecture" });
    await call("create_doc", { collection: "arch", title: "Overview" });
    const attached = await call("attach", { subject: "list://WEB/Beta", target: "doc://arch/overview", note: "the plan" });
    expect(attached).toMatchObject({ isError: false, data: { subject: "list://WEB/Beta", uri: "doc://arch/overview", note: "the plan" } });
    expect(await call("list_attachments", { subject: "list://WEB/Beta" })).toMatchObject({ isError: false, data: [{ id: attached.data.id, title: "Overview" }] });
    expect(await call("detach", { subject: "list://WEB/Beta", target: "doc://arch/overview" })).toMatchObject({ isError: false, data: { detached: { id: attached.data.id } } });
    expect(await call("list_attachments", { subject: "list://WEB/Beta" })).toMatchObject({ isError: false, data: [] });
    expect(await call("attach", { subject: "list://WEB/Nope", target: "doc://arch/overview" })).toMatchObject({ isError: true, data: { error: "NOT_FOUND", hint: expect.stringContaining("list://") } });
  });

  it("creates collections and lists them, attributed to personas", async () => {
    const { call, svc } = await connect();
    await call("create_space", { name: "Website", key: "WEB" });
    await call("register_agent", { id: "writer", display_name: "Writer" });
    const created = await call("create_collection", { actor: "writer", key: "arch", name: "Architecture", description: "System overviews.", space: "WEB" });
    expect(created).toMatchObject({ isError: false, data: { key: "arch", uri: "doc://arch/", space: "space://WEB", created_by: "writer" } });

    const listed = await call("list_docs");
    expect(listed.data.collections).toEqual([created.data]);

    const dup = await call("create_collection", { key: "arch", name: "Again" });
    expect(dup).toMatchObject({ isError: true, data: { error: "CONFLICT" } });
    expect(dup.data.hint).toBeTruthy();

    const { entries } = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(entries.map((e) => [e.actor, e.via, e.action])).toEqual([["writer", "tester", "collection_created"]]);
  });

  it("moves a collection into a folder of its space and out again with update_collection (SCAFF-5)", async () => {
    const { call } = await connect();
    await call("create_space", { name: "Website", key: "WEB" });
    await call("create_folder", { space: "WEB", name: "Design" });
    await call("create_collection", { key: "arch", name: "Architecture", space: "WEB" });
    expect((await call("update_collection", { collection: "arch", folder: "Design" })).data.folder).toBe("folder://WEB/Design");
    expect((await call("list_docs", { space: "WEB" })).data.collections.map((c: { key: string }) => c.key)).toEqual(["arch"]);
    const missing = await call("update_collection", { collection: "arch", folder: "Nope" });
    expect(missing).toMatchObject({ isError: true, data: { error: "NOT_FOUND", hint: expect.stringContaining("create_folder") } });
    expect((await call("update_collection", { collection: "arch", folder: null })).data.folder).toBeUndefined(); // nulls are dropped
    // `space` filters the collections; with `collection` (the page tree) it is refused, not ignored.
    const both = await call("list_docs", { collection: "arch", space: "WEB" });
    expect(both).toMatchObject({ isError: true, data: { error: "VALIDATION", hint: expect.stringContaining("Drop `space`") } });
  });

  it("creates, nests, edits and reads pages, with conflicts reported and docs readable as resources", async () => {
    const { call, client, svc } = await connect();
    await call("create_collection", { key: "arch", name: "Architecture" });
    const page = await call("create_doc", { collection: "arch", title: "System overview", content: "# Overview" });
    expect(page).toMatchObject({ isError: false, data: { uri: "doc://arch/system-overview", version: 1, content: "# Overview", created_by: "tester" } });
    await call("create_doc", { collection: "arch", title: "API", parent: "system-overview" });

    const tree = await call("list_docs", { collection: "arch" });
    expect(tree.data.docs).toMatchObject([{ slug: "system-overview", child_count: 1, children: [{ slug: "api", uri: "doc://arch/api" }] }]);
    expect(tree.data.docs[0]).not.toHaveProperty("content");
    expect((await call("list_docs")).data.collections).toHaveLength(1);

    const edited = await call("update_doc", { doc: "doc://arch/system-overview", append: "More.", expected_version: 1 });
    expect(edited.data).toMatchObject({ version: 2, content: "# Overview\n\nMore." });
    const conflict = await call("update_doc", { doc: "doc://arch/system-overview", content: "Lost", expected_version: 1 });
    expect(conflict).toMatchObject({ isError: true, data: { error: "CONFLICT" } });
    expect(conflict.data.hint).toContain("get_doc");
    expect((await call("get_doc", { doc: "arch/system-overview" })).data).toEqual(edited.data);
    const top = await call("update_doc", { doc: "arch/api", parent: null });
    expect([top.isError, top.data.parent, top.data.version]).toEqual([false, undefined, 2]); // nulls are dropped

    const listed = await client.listResources();
    expect(listed.resources.map((r) => r.uri)).toEqual(expect.arrayContaining(["doc://arch/system-overview", "doc://arch/api"]));
    const res = await client.readResource({ uri: "doc://arch/system-overview" });
    expect(JSON.parse((res.contents[0] as { text: string }).text)).toEqual(edited.data);
    await expect(client.readResource({ uri: "doc://arch/missing" })).rejects.toThrow(/NOT_FOUND/);

    const { entries } = await svc.services.activity.getActivity({ subject: "doc://arch/" });
    expect(entries.map((e) => e.action)).toEqual(["collection_created", "doc_created", "doc_created", "doc_updated", "doc_updated"]);
  });

  it("deletes an archived page and its subtree with delete_doc, refusing a live one with a hint", async () => {
    const { call } = await connect();
    await call("create_collection", { key: "arch", name: "Architecture" });
    const page = await call("create_doc", { collection: "arch", title: "Old notes" });
    await call("create_doc", { collection: "arch", title: "Old child", parent: "old-notes" });
    const live = await call("delete_doc", { doc: "arch/old-notes" });
    expect(live).toMatchObject({ isError: true, data: { error: "VALIDATION" } });
    expect(live.data.hint).toContain("update_doc");
    await call("update_doc", { doc: "arch/old-notes", archived: true });
    const done = await call("delete_doc", { doc: page.data.stable_uri, expected_version: 2 });
    expect(done.data).toMatchObject({ deleted: { id: page.data.id, uri: "doc://arch/old-notes" }, descendants: [{ uri: "doc://arch/old-child" }] });
    expect((await call("get_doc", { doc: "arch/old-notes" })).data.error).toBe("NOT_FOUND");
    expect((await call("list_docs", { collection: "arch", include_archived: true })).data.docs).toEqual([]);
  });

  it("finds a page, reads its outline and one section, and replaces that section (DOCS-5)", async () => {
    const { call } = await connect();
    await call("create_collection", { key: "ops", name: "Operations" });
    const content = `# Runbook\n\n${"Background. ".repeat(800)}\n\n## Rollback\n\nRevert the release.\n\n## Contacts\n\nOn call.\n`;
    await call("create_doc", { collection: "ops", title: "Runbook", content });
    const found = await call("search_docs", { query: "revert" });
    expect(found.data.results).toHaveLength(1);
    expect(found.data.results[0]).toMatchObject({ uri: "doc://ops/runbook", section: { slug: "rollback", uri: "doc://ops/runbook#rollback" } });
    const outline = await call("get_doc", { doc: "doc://ops/runbook" });
    expect(outline.data.content).toBeUndefined();
    expect(outline.data.outline.map((o: { slug: string }) => o.slug)).toEqual(["runbook", "rollback", "contacts"]);
    const section = await call("get_doc", { doc: found.data.results[0].section.uri });
    expect(section.data.section.content).toBe("## Rollback\n\nRevert the release.\n\n");
    const edited = await call("update_doc", { doc: "doc://ops/runbook", section: "rollback", section_content: "## Rollback\n\nRedeploy the previous tag.", expected_version: 1 });
    expect(edited.data).toMatchObject({ version: 2, size: content.replace("Revert the release.", "Redeploy the previous tag.").length });
    expect((await call("get_doc", { doc: "doc://ops/runbook", section: "contacts" })).data.section.content).toBe("## Contacts\n\nOn call.\n");
    const missing = await call("get_doc", { doc: "doc://ops/runbook", section: "nope" });
    expect(missing).toMatchObject({ isError: true, data: { error: "NOT_FOUND" } });
    expect(missing.data.hint).toContain('"rollback"');
  });

  it("stores text files with create_asset and places them in the tree as file docs", async () => {
    const { call } = await connect();
    await call("create_collection", { key: "runs", name: "Test runs" });
    const log = await call("create_asset", { text: "not ok 1 - login\n", filename: "run.log", title: "Run 1" });
    expect(log).toMatchObject({ isError: false, data: { media_type: "text/plain", size_bytes: 17, status: "ready", created_by: "tester" } });
    expect(log.data.uri).toMatch(/^asset:\/\/ast_/);
    const binary = await call("create_asset", { text: "x", filename: "shot.png" });
    expect(binary).toMatchObject({ isError: true, data: { error: "VALIDATION" } });
    const file = await call("create_doc", { collection: "runs", title: "Run 1 log", asset: log.data.uri });
    expect(file.data).toMatchObject({ kind: "file", asset: { uri: log.data.uri, content_url: log.data.content_url } });
    expect((await call("get_doc", { doc: file.data.uri })).data).toEqual(file.data);
  });

  it("requests uploads for several files in one call; without a request address or public URL it says to set one", async () => {
    const { call, svc, client } = await connect();
    const res = await call("request_upload", { files: [{ filename: "a.png" }, { filename: "b.png", media_type: "image/png" }] });
    // The in-memory transport has no HTTP request: no address for the URLs.
    expect(res).toMatchObject({ isError: true, data: { error: "VALIDATION" } });
    expect(res.data.hint).toContain("SCAFFOLD_PUBLIC_URL");
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "http://127.0.0.1:9");
    try {
      const ok = await call("request_upload", { files: [{ filename: "a.png" }, { filename: "b.png", media_type: "image/png" }] });
      expect(ok.isError).toBe(false);
      expect(ok.data.uploads.map((u: { command: string }) => u.command.startsWith("curl "))).toEqual([true, true]);
      expect((await svc.services.assets.getAsset(ok.data.uploads[0].uri)).status).toBe("pending");
      const tooMany = await client.callTool({ name: "request_upload", arguments: { files: Array.from({ length: 21 }, (_, i) => ({ filename: `${i}.png` })) } });
      expect(tooMany.isError).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      if (dataDir) vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
    }
  });

  it("has no upload_file: agents upload with request_upload and the PUT (decisions.md D88)", async () => {
    const { client } = await connect();
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("upload_file");
  });
});
