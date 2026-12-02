// End-to-end smoke test: spawns the built MCP server over stdio and drives it like an agent would.
// Usage: SCAFFOLD_DATABASE_URL=sqlite:/tmp/x.db node packages/tasker-mcp/scripts/smoke.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { readEnv } from "@scaffold/tasker-core";

const server = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [server],
  env: { ...process.env, SCAFFOLD_ACTOR: readEnv("ACTOR") ?? "smoke-agent" },
  stderr: "inherit",
});
const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(transport);

const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  const data = JSON.parse(res.content[0].text);
  console.log(`\n▶ ${name} ${JSON.stringify(args)}${res.isError ? "  [error]" : ""}\n${JSON.stringify(data).slice(0, 400)}`);
  return data;
};

const tools = await client.listTools();
console.log("tools:", tools.tools.map((t) => t.name).join(", "));
console.log("instructions present:", !!client.getInstructions());

await call("get_overview");
await call("update_task", { task: "NOPE-1", status: "done" });
await call("create_space", { name: "Smoke Test", key: "SMK" });
await call("create_tasks", {
  space: "SMK",
  tasks: [
    { title: "Design schema", priority: "high", tags: ["backend"] },
    { title: "Build API", depends_on: ["SMK-1"], subtasks: [{ title: "Routes" }, { title: "Validation" }] },
  ],
});
await call("claim_task", {});
await call("update_task", { task: "SMK-1", status: "shipped" });
await call("add_comment", { task: "SMK-1", kind: "progress", body: "Tables drafted." });
await call("update_task", { task: "SMK-1", status: "done", comment: "Schema merged.", comment_kind: "result", metadata: { pr: "https://example.com/pr/1" } });
await call("query_tasks", { space: "SMK", ready_only: true });
const t = await call("get_task", { task: "SMK-2" });
console.log("\nSMK-2 subtasks:", t.subtasks.map((s) => s.ref).join(","), "blocked:", t.blocked);
await call("get_activity", { space: "SMK", limit: 3 });

// Personas: one connection, several attributed identities.
await call("register_agent", { id: "planner", display_name: "Planner", description: "Breaks goals into tasks" });
await call("register_agent", { id: "reviewer", display_name: "Reviewer", description: "Reviews finished work" });
await call("create_tasks", { actor: "planner", space: "SMK", tasks: [{ title: "Write release notes" }] });
await call("add_comment", { actor: "reviewer", task: "SMK-1", kind: "result", body: "Reviewed: schema looks good." });
await call("add_comment", { actor: "reveiwer", task: "SMK-1", body: "typo'd persona" });
const acts = await call("get_activity", { space: "SMK", limit: 2 });
console.log("\nattribution:", acts.entries.map((e) => `${e.actor} via ${e.via}: ${e.summary}`).join(" | "));

// Resources: tasks and spaces as attachable context.
const templates = await client.listResourceTemplates();
console.log("\nresource templates:", templates.resourceTemplates.map((r) => r.uriTemplate).join(", "));
const resources = await client.listResources();
console.log("resources:", resources.resources.map((r) => r.uri).join(", "));
const read = await client.readResource({ uri: "task://SMK-2" });
const viaResource = JSON.parse(read.contents[0].text);
const viaTool = await call("get_task", { task: "SMK-2" });
console.log("task://SMK-2 matches get_task:", JSON.stringify(viaResource) === JSON.stringify(viaTool));
const space = JSON.parse((await client.readResource({ uri: "space://smk" })).contents[0].text);
console.log("space://smk:", space.key, "open top-level tasks:", space.open_tasks.map((t) => t.ref).join(","));
const done = await client.complete({ ref: { type: "ref/resource", uri: "task://{ref}" }, argument: { name: "ref", value: "SMK-" } });
console.log("complete SMK-:", done.completion.values.join(","));
try {
  await client.readResource({ uri: "task://NOPE-9" });
} catch (e) {
  console.log("missing task error:", e.message);
}

// Prompts: built-in mechanics + editable playbook text, resolved on every prompts/get.
const prompts = await client.listPrompts();
console.log("\nprompts:", prompts.prompts.map((p) => `${p.name}(${(p.arguments ?? []).map((a) => a.name + (a.required ? "" : "?")).join(", ")})`).join(", "));
const promptText = async (name, args) => (await client.getPrompt({ name, arguments: args })).messages[0].content.text;
const before = await promptText("review_task", { task: "SMK-1" });
console.log("review_task uses built-in process:", before.includes('Judge the work against the task\'s "Done when" line'));
console.log("prompt registered reviewer persona:", (await call("get_overview")).actors.some((a) => a.id === "reviewer"));

// Override the SMK review playbook out-of-band (as an admin would) and re-fetch on the same connection.
const { execFileSync } = await import("node:child_process");
const admin = fileURLToPath(new URL("../../scaffold-server/dist/admin.js", import.meta.url));
execFileSync(process.execPath, [admin, "playbook", "set", "review", "--space", "SMK", "--file", "-"], { input: "- Smoke rule: two approvals required." });
const after = await promptText("review_task", { task: "SMK-1" });
console.log("override applied without reconnect:", after.includes("Smoke rule: two approvals required.") && !after.includes("Judge the work"));
const plan = await promptText("plan_goal", { goal: "Ship v2", space: "SMK" });
console.log("plan_goal mentions space + planner:", plan.includes("space SMK") && plan.includes('actor: "planner"'));
const spaceDone = await client.complete({ ref: { type: "ref/prompt", name: "plan_goal" }, argument: { name: "space", value: "s" } });
console.log("complete plan_goal space 's':", spaceDone.completion.values.join(","));
try {
  await client.getPrompt({ name: "review_task", arguments: { task: "NOPE-1" } });
} catch (e) {
  console.log("missing task prompt error:", e.message);
}
execFileSync(process.execPath, [admin, "playbook", "reset", "review", "--space", "SMK"]);

await client.close();

// Docs (DOCS-1): the stdio server above carries Tasker's tools only, so Docs is driven through the
// built HTTP server, which composes every module, on the same database: its /mcp and its REST API.
const { spawn } = await import("node:child_process");
const { createServer } = await import("node:net");
const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
const port = await new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
const base = `http://127.0.0.1:${port}`;
// Unlike the Tasker steps above, which print what they see, every Docs check fails the script.
const check = (ok, what) => {
  console.log(`${what}: ${ok}`);
  if (!ok) throw new Error(`smoke check failed: ${what}`);
};
const http = spawn(process.execPath, [fileURLToPath(new URL("../../scaffold-server/dist/index.js", import.meta.url))], {
  env: { ...process.env, SCAFFOLD_HOST: "127.0.0.1", SCAFFOLD_PORT: String(port), SCAFFOLD_AUTH: "none", SCAFFOLD_USER: "smoke-human" },
  stdio: ["ignore", "ignore", "inherit"],
});
try {
  for (let i = 0; ; i++) {
    const ok = await fetch(`${base}/healthz`).then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 100) throw new Error("the HTTP server didn't become healthy");
    await new Promise((r) => setTimeout(r, 100));
  }
  const docs = new Client({ name: "smoke-docs", version: "0.0.0" });
  await docs.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  const docTools = (await docs.listTools()).tools.map((t) => t.name);
  check(["list_docs", "get_doc", "create_doc", "update_doc", "search_docs", "create_collection", "create_asset", "attach", "detach"].every((n) => docTools.includes(n)) && docTools.includes("get_overview"), "\n/mcp has docs and tasker tools");
  // Fails on an error result unless `expectError` names the error code it should be.
  const callDocs = async (name, args = {}, expectError) => {
    const res = await docs.callTool({ name, arguments: args });
    const data = JSON.parse(res.content[0].text);
    console.log(`\n▶ /mcp ${name} ${JSON.stringify(args)}${res.isError ? "  [error]" : ""}\n${JSON.stringify(data).slice(0, 400)}`);
    if (expectError) check(!!res.isError && data.error === expectError && !!data.hint, `${name} fails with ${expectError} and a hint`);
    else check(!res.isError, `${name} succeeds`);
    return data;
  };
  const created = await callDocs("create_collection", { key: "smk", name: "Smoke docs", description: "Pages written by the smoke test.", space: "SMK" });
  check(created.key === "smk" && created.uri === "doc://smk/" && created.space === "space://SMK", "collection created with its uri and space link");
  await callDocs("create_collection", { key: "smk", name: "Duplicate" }, "CONFLICT");
  const listed = await callDocs("list_docs");
  check(listed.collections.find((c) => c.key === "smk")?.space === "space://SMK", "list_docs shows the collection linked to its space");
  const history = await callDocs("get_activity", { subject: "doc://smk/" });
  check(history.entries.map((e) => `${e.action} ${e.subject}`).join(",") === "collection_created doc://smk/", "collection activity under doc://smk/");
  const page = await callDocs("create_doc", { collection: "smk", title: "Smoke overview", content: "# Smoke" });
  check(page.uri === "doc://smk/smoke-overview" && page.version === 1, "page created with a slug from its title");
  await callDocs("create_doc", { collection: "smk", title: "Child", parent: "smoke-overview" });
  const tree = await callDocs("list_docs", { collection: "smk" });
  check(tree.docs[0]?.slug === "smoke-overview" && tree.docs[0].children[0]?.slug === "child", "list_docs shows the page tree");
  const edited = await callDocs("update_doc", { doc: page.uri, append: "More.", expected_version: 1 });
  check(edited.version === 2 && edited.content === "# Smoke\n\nMore.", "update_doc appends with a version check");
  await callDocs("update_doc", { doc: page.uri, content: "Lost", expected_version: 1 }, "CONFLICT");
  await callDocs("update_doc", { doc: page.uri, parent: "child" }, "VALIDATION");
  const read = await callDocs("get_doc", { doc: page.stable_uri });
  check(read.content === edited.content, "get_doc reads the page by its stable link");
  const resource = await docs.readResource({ uri: page.uri });
  check(JSON.parse(resource.contents[0].text).version === 2, "the page is readable as a doc:// resource");
  const pageHistory = await callDocs("get_activity", { subject: "doc://smk/" });
  check(pageHistory.entries.map((e) => e.action).join(",") === "collection_created,doc_created,doc_created,doc_updated", "page activity under the collection's prefix");
  // DOCS-5: search, outline, one section read and replaced.
  const runbook = await callDocs("create_doc", { collection: "smk", title: "Runbook", content: "# Runbook\n\n```sh\n# not a heading\n```\n\n## Rollback\n\nRevert it.\n\n## Rollback\n\nAgain.\n" });
  check(runbook.outline.map((o) => o.slug).join(",") === "runbook,rollback,rollback-2", "get_doc outlines a page, skipping code fences and numbering repeated headings");
  const found = await callDocs("search_docs", { query: "revert", collection: "smk" });
  check(found.results.length === 1 && found.results[0].section?.uri === "doc://smk/runbook#rollback", "search_docs finds the page and the section the match is in");
  const section = await callDocs("get_doc", { doc: found.results[0].section.uri });
  check(section.section?.content === "## Rollback\n\nRevert it.\n\n", "get_doc reads one section by its #link");
  const replaced = await callDocs("update_doc", { doc: runbook.uri, section: "rollback-2", section_content: "## Rollback\n\nOnce more.", expected_version: 1 });
  check(replaced.version === 2 && replaced.content.endsWith("## Rollback\n\nOnce more.\n"), "update_doc replaces one section");
  await callDocs("get_doc", { doc: runbook.uri, section: "nope" }, "NOT_FOUND");

  // Assets (DOCS-4): a text file inline, placed in the tree as a file doc, and served with ranges.
  const asset = await callDocs("create_asset", { text: "ok 1 - smoke\n", filename: "smoke.log" });
  check(/^asset:\/\/ast_/.test(asset.uri) && asset.media_type === "text/plain" && asset.status === "ready", "create_asset stores a text file");
  await callDocs("create_asset", { text: "x", filename: "shot.png" }, "VALIDATION");
  const fileDoc = await callDocs("create_doc", { collection: "smk", title: "Smoke log", asset: asset.uri });
  check(fileDoc.kind === "file" && fileDoc.asset?.uri === asset.uri, "create_doc places the asset in the tree as a file doc");
  // Uploads (DOCS-6): request_upload's curl command, run as an agent would, in the file's directory.
  {
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { execSync } = await import("node:child_process");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "smoke-upload-"));
    try {
      writeFileSync(join(dir, "smoke shot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
      const { uploads } = await callDocs("request_upload", { files: [{ filename: "smoke shot.png" }] });
      check(uploads[0].upload_url.startsWith(`${base}/api/uploads/upl_`), "request_upload returns an upload URL on this server");
      let out;
      if (process.platform === "win32") {
        // The command is for a POSIX shell (Git Bash or WSL on Windows); send the same PUT with fetch instead.
        console.log("(win32: the curl command is for a POSIX shell; sending the PUT with fetch)");
        const { readFileSync } = await import("node:fs");
        out = await (await fetch(uploads[0].upload_url, { method: "PUT", body: readFileSync(join(dir, "smoke shot.png")) })).json();
      } else {
        out = JSON.parse(execSync(uploads[0].command, { cwd: dir, encoding: "utf8", shell: "/bin/sh" }));
      }
      check(out.status === "ready" && out.width === 1 && out.uri === uploads[0].uri, "the upload command stores the file");
      const shot = await fetch(`${base}${out.content_url}`);
      check(shot.ok && (await shot.arrayBuffer()).byteLength === out.size_bytes, "the uploaded file is served");
      const again = await fetch(uploads[0].upload_url, { method: "PUT", body: "x" });
      check(again.status === 409, "an upload URL works once");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  // Attachments (DOCS-7): a page and a file on a task, shown on get_task through the composition.
  await callDocs("attach", { subject: "SMK-1", target: page.uri, note: "schema notes" });
  await callDocs("attach", { subject: "task://SMK-1", target: asset.uri });
  await callDocs("attach", { subject: "SMK-1", target: asset.uri }, "CONFLICT");
  await callDocs("attach", { subject: "SMK-99", target: asset.uri }, "NOT_FOUND");
  const attachedTask = await callDocs("get_task", { task: "SMK-1" });
  check(attachedTask.attachments?.map((a) => a.uri).join(",") === `${page.uri},${asset.uri}` && attachedTask.attachment_count === 2, "get_task lists the task's attachments");
  check(attachedTask.recent_activity.some((e) => e.action === "attached" && e.subject === asset.uri), "the attach entries are in the task's history");
  await callDocs("detach", { subject: "SMK-1", target: asset.uri });
  check((await callDocs("get_task", { task: "SMK-1" })).attachments.length === 1, "detach removes the attachment");
  await docs.close();
  const content = await fetch(`${base}${asset.content_url}`, { headers: { Range: "bytes=3-" } });
  check(content.status === 206 && (await content.text()) === "1 - smoke\n" && content.headers.get("etag") === `"${asset.sha256}"`, `GET ${asset.content_url} serves a range with its ETag`);
  const res = await fetch(`${base}/api/collections`);
  const rest = await res.json();
  check(res.ok && rest.map((c) => c.key).join(",") === "smk", "GET /api/collections lists it");
  const docsRes = await fetch(`${base}/api/collections/smk/docs/smoke-overview`);
  check(docsRes.ok && (await docsRes.json()).version === 2, "GET /api/collections/smk/docs/smoke-overview reads the page");
  const searchRes = await fetch(`${base}/api/docs/search?q=once+more`);
  check(searchRes.ok && (await searchRes.json()).results[0]?.uri === "doc://smk/runbook", "GET /api/docs/search finds the page");
  const sectionRes = await fetch(`${base}/api/collections/smk/docs/runbook?section=rollback-2`);
  check(sectionRes.ok && (await sectionRes.json()).section?.slug === "rollback-2", "GET ...?section= reads one section");
} finally {
  // Wait for the server to exit before the stdio server reopens the same SQLite file.
  const exited = new Promise((done) => (http.exitCode !== null || http.signalCode !== null ? done() : http.once("exit", done)));
  http.kill();
  await exited;
}

// The stdio server (Tasker only) still opens a database that Docs has migrated.
const again = new Client({ name: "smoke-again", version: "0.0.0" });
await again.connect(new StdioClientTransport({ command: process.execPath, args: [server], env: { ...process.env }, stderr: "inherit" }));
const overview = JSON.parse((await again.callTool({ name: "get_overview", arguments: {} })).content[0].text);
if (!Array.isArray(overview.spaces)) throw new Error("smoke check failed: the tasker-only stdio server reopens the docs-migrated database");
console.log("\ntasker-only stdio server reopens the docs-migrated database: true");
await again.close();
