// End-to-end smoke test: sets up the first admin with `scaffold server init`, starts the built HTTP
// server (scaffold-server's index.js, every module) and drives its `scaffold` MCP server at /mcp like an agent would, with an agent token as
// `.mcp.json` sends it (MCP is over HTTP only, decisions.md D88), then checks the REST API, uploads
// and the SCAFFOLD_MCP_MODULES filter.
// Usage: SCAFFOLD_DATABASE_URL=postgres://... node packages/tasker-mcp/scripts/smoke.mjs
// on an empty scratch database or schema (scripts/task/check.mjs makes one: a schema it drops after).
// Without a Postgres URL (unset, or a `sqlite:` one from before decisions.md D86, as an older
// check.mjs passes), it makes a scratch schema of its own on the test database
// (SCAFFOLD_TEST_DATABASE_URL, else SANDBOX_POSTGRES_URL, else compose.test.yaml's) and drops it at
// the end. Docs' files go to SCAFFOLD_DATA_DIR when set, else to a temp dir removed at the end,
// never to the default ~/.scaffold/data.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { execFileSync, execSync, spawn, spawnSync, spawnSync as runSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync as makeTempDir, rmSync as removeDir } from "node:fs";
import { createServer } from "node:net";
import { tmpdir as osTmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { readEnv } from "@scaffold/tasker-core";

// Every server this script starts inherits process.env, so they share the one data dir and database.
const tempDataDir = readEnv("DATA_DIR") ? null : makeTempDir(joinPath(osTmpdir(), "smoke-data-"));
if (tempDataDir) process.env.SCAFFOLD_DATA_DIR = tempDataDir;
// The scaffold CLI's home, so it never reads or writes a real ~/.scaffold/cli.json.
const cliHome = makeTempDir(joinPath(osTmpdir(), "smoke-cli-"));

const givenUrl = readEnv("DATABASE_URL")?.trim() ?? "";
let scratchSchema = null;
let adminUrl = null;
if (!/^postgres(ql)?:\/\//.test(givenUrl)) {
  adminUrl = readEnv("TEST_DATABASE_URL")?.trim() || process.env.SANDBOX_POSTGRES_URL?.trim() || "postgres://tasker:tasker@127.0.0.1:55432/tasker_test";
  scratchSchema = `smoke_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create schema "${scratchSchema}"`);
  await admin.end();
  const scoped = new URL(adminUrl);
  scoped.searchParams.set("options", `-c search_path=${scratchSchema}`);
  process.env.SCAFFOLD_DATABASE_URL = scoped.toString();
  console.log(`smoke: ${givenUrl ? `"${givenUrl}" is not a Postgres URL` : "no SCAFFOLD_DATABASE_URL"}; using the scratch schema ${scratchSchema} of the test database`);
}

// The HTTP servers this script started and hasn't stopped yet.
const running = new Set();
// Runs on success and on a failed check alike, stopping any server still running; "exit" handlers
// must be synchronous, so the schema is dropped by a short child process.
process.on("exit", () => {
  for (const child of running) child.kill();
  if (tempDataDir) removeDir(tempDataDir, { recursive: true, force: true });
  removeDir(cliHome, { recursive: true, force: true });
  if (scratchSchema) {
    const drop = `const pg = (await import("pg")).default; const c = new pg.Client({ connectionString: process.argv[1] }); await c.connect(); await c.query('drop schema if exists "${scratchSchema}" cascade'); await c.end();`;
    runSync(process.execPath, ["--input-type=module", "-e", drop, adminUrl], { cwd: fileURLToPath(new URL(".", import.meta.url)), stdio: "inherit" });
  }
});

const httpEntry = fileURLToPath(new URL("../../scaffold-server/dist/index.js", import.meta.url));
const cliEntry = fileURLToPath(new URL("../../scaffold-cli/dist/main.js", import.meta.url));

// The first admin, set up as a person sets up an instance (`scaffold server init`, its password on
// stdin), which prints a human admin token for the CLI.
const initialised = execFileSync(process.execPath, [httpEntry, "init", "--admin", "smoke-admin"], { encoding: "utf8", input: "smoke-password-123\n" });
const adminToken = /store it now:\s+(\S+)/.exec(initialised)?.[1];
if (!adminToken) throw new Error(`scaffold server init printed no token:\n${initialised}`);
// The admin agent token `.mcp.json` sends, made once the server is up (POST /api/tokens, as the web
// app's token screen does); the admin role lets the steps below use admin-only tools.
let authHeaders;
// The scaffold CLI, signed in as the admin through SCAFFOLD_URL and SCAFFOLD_TOKEN (no profile file).
const scaffoldCli = (base, args, input) =>
  execFileSync(process.execPath, [cliEntry, ...args], { encoding: "utf8", input, env: { ...process.env, HOME: cliHome, USERPROFILE: cliHome, SCAFFOLD_URL: base, SCAFFOLD_TOKEN: adminToken } });

/** Starts the HTTP server on a free port with `env` added; `stop()` ends it. */
async function startHttpServer(env = {}) {
  const port = await new Promise((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const http = spawn(process.execPath, [httpEntry], {
    env: { ...process.env, SCAFFOLD_HOST: "127.0.0.1", SCAFFOLD_PORT: String(port), ...env },
    stdio: ["ignore", "ignore", "inherit"],
  });
  running.add(http);
  const stop = async () => {
    const exited = new Promise((done) => (http.exitCode !== null || http.signalCode !== null ? done() : http.once("exit", done)));
    http.kill();
    await exited;
    running.delete(http);
  };
  try {
    for (let i = 0; ; i++) {
      const ok = await fetch(`${base}/healthz`).then((r) => r.ok, () => false);
      if (ok) break;
      if (i > 100) throw new Error("the HTTP server didn't become healthy");
      await new Promise((r) => setTimeout(r, 100));
    }
  } catch (err) {
    await stop();
    throw err;
  }
  return { base, stop };
}

/** An MCP client on `base`/mcp, sending the agent token as `.mcp.json`'s headers do. */
async function connectHttp(base, name = "smoke") {
  const mcp = new Client({ name, version: "0.0.0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: authHeaders } }));
  return mcp;
}

const main = await startHttpServer();
const base = main.base;
{
  const res = await fetch(`${base}/api/tokens`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ agent: "smoke-agent", role: "admin" }) });
  const made = await res.json();
  if (!res.ok || !made.token) throw new Error(`POST /api/tokens made no agent token: ${res.status} ${JSON.stringify(made)}`);
  authHeaders = { Authorization: `Bearer ${made.token}` };
}
const client = await connectHttp(base);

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

// Override the SMK review playbook out-of-band (an admin with the scaffold CLI) and re-fetch on the same connection.
scaffoldCli(base, ["playbook", "set", "review", "--space", "SMK", "--file", "-"], "- Smoke rule: two approvals required.");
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
scaffoldCli(base, ["playbook", "reset", "review", "--space", "SMK"]);

// Docs on the same connection (DOCS-11: one server serves every module). Unlike the Tasker
// steps above, which print what they see, every check from here on fails the script.
const check = (ok, what) => {
  console.log(`${what}: ${ok}`);
  if (!ok) throw new Error(`smoke check failed: ${what}`);
};
// Fails on an error result unless `expectError` names the error code it should be.
const callOn = (mcp, label) => async (name, args = {}, expectError) => {
  const res = await mcp.callTool({ name, arguments: args });
  const data = JSON.parse(res.content[0].text);
  console.log(`\n▶ ${label}${name} ${JSON.stringify(args)}${res.isError ? "  [error]" : ""}\n${JSON.stringify(data).slice(0, 400)}`);
  if (expectError) check(!!res.isError && data.error === expectError && !!data.hint, `${name} fails with ${expectError} and a hint`);
  else check(!res.isError, `${name} succeeds`);
  return data;
};
// Folders (TASKER-15): a list goes into a folder and back out, and query_tasks filters by folder.
{
  const strict = callOn(client, "");
  await strict("create_folder", { space: "SMK", name: "Releases" });
  const list = await strict("create_list", { space: "SMK", name: "v1", folder: "Releases" });
  check(list.folder?.name === "Releases", "create_list puts the list in the folder");
  await strict("create_tasks", { space: "SMK", list: "v1", tasks: [{ title: "Tag v1" }] });
  const inFolder = await strict("query_tasks", { space: "SMK", folder: "Releases" });
  check(inFolder.tasks.map((t) => t.title).join() === "Tag v1", "query_tasks({folder}) returns only that folder's tasks");
  const smk = (await strict("get_overview")).spaces.find((s) => s.key === "SMK");
  check(smk.folders[0].lists[0].name === "v1" && !smk.lists.some((l) => l.name === "v1"), "get_overview shows the list under its folder");
  const out = await strict("update_list", { space: "SMK", list: "v1", folder: null });
  check(out.folder === undefined, "update_list moves the list out of the folder");
  await strict("create_folder", { space: "SMK", name: "releases" }, "CONFLICT");
}

const DOCS_TOOLS = ["list_docs", "get_doc", "create_doc", "update_doc", "delete_doc", "search_docs", "create_collection", "update_collection", "create_asset", "request_upload", "attach", "detach", "list_attachments"];
const toolNames = tools.tools.map((t) => t.name);
check(client.getServerVersion()?.name === "scaffold", "\n/mcp is named scaffold");
check([...DOCS_TOOLS, "get_overview"].every((n) => toolNames.includes(n)) && !toolNames.includes("upload_file"), "/mcp lists Tasker's and Docs' tools, without upload_file (D88)");
const callDocs = callOn(client, "");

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
const readPage = await callDocs("get_doc", { doc: page.stable_uri });
check(readPage.content === edited.content, "get_doc reads the page by its stable link");
const pageResource = await client.readResource({ uri: page.uri });
check(JSON.parse(pageResource.contents[0].text).version === 2, "the page is readable as a doc:// resource");
const pageHistory = await callDocs("get_activity", { subject: "doc://smk/" });
check(pageHistory.entries.map((e) => e.action).join(",") === "collection_created,doc_created,doc_created,doc_updated", "page activity under the collection's prefix");
// SCAFF-5: a collection goes into a folder of its space (Releases, from the folder block above) and back out.
const placed = await callDocs("update_collection", { collection: "smk", folder: "Releases" });
check(placed.folder === "folder://SMK/Releases", "update_collection puts the collection in a folder of its space");
check((await callDocs("list_docs", { space: "SMK" })).collections.map((c) => c.key).join(",") === "smk", "list_docs lists one space's collections");
await callDocs("update_collection", { collection: "smk", folder: "folder://SMK/Nope" }, "NOT_FOUND");
check((await callDocs("update_collection", { collection: "smk", folder: null })).folder === undefined, "update_collection takes it out to the space's root");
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

// Deleting for good (DOCS-13): only an archived page, with its subtree; the slug is free again.
const old = await callDocs("create_doc", { collection: "smk", title: "Old notes" });
await callDocs("create_doc", { collection: "smk", title: "Old child", parent: "old-notes" });
await callDocs("delete_doc", { doc: old.uri }, "VALIDATION");
await callDocs("update_doc", { doc: old.uri, archived: true });
const gone = await callDocs("delete_doc", { doc: old.stable_uri, expected_version: 2 });
check(gone.deleted.uri === "doc://smk/old-notes" && gone.descendants.map((d) => d.uri).join() === "doc://smk/old-child", "delete_doc removes an archived page and its subtree");
await callDocs("get_doc", { doc: old.uri }, "NOT_FOUND");
check((await callDocs("create_doc", { collection: "smk", title: "Old notes" })).slug === "old-notes", "a deleted page's slug is free again");

// Assets (DOCS-4): a text file inline, placed in the tree as a file doc.
const asset = await callDocs("create_asset", { text: "ok 1 - smoke\n", filename: "smoke.log" });
check(/^asset:\/\/ast_/.test(asset.uri) && asset.media_type === "text/plain" && asset.status === "ready", "create_asset stores a text file");
await callDocs("create_asset", { text: "x", filename: "shot.png" }, "VALIDATION");
const fileDoc = await callDocs("create_doc", { collection: "smk", title: "Smoke log", asset: asset.uri });
check(fileDoc.kind === "file" && fileDoc.asset?.uri === asset.uri, "create_doc places the asset in the tree as a file doc");

const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const scratch = mkdtempSync(join(tmpdir(), "smoke-upload-"));
writeFileSync(join(scratch, "smoke shot.png"), PNG);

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
// SCAFF-9: a milestone takes attachments by its list:// link, logged in its space.
await callDocs("create_list", { space: "SMK", name: "Smoke milestone", milestone: true });
const onList = await callDocs("attach", { subject: "list://SMK/Smoke milestone", target: asset.uri });
check(onList.subject === "list://SMK/Smoke milestone", "attach takes a list:// subject");
check((await callDocs("list_attachments", { subject: "list://SMK/Smoke milestone" })).map((a) => a.uri).join(",") === asset.uri, "list_attachments lists a milestone's attachments");
await callDocs("detach", { subject: "list://SMK/Smoke milestone", target: asset.uri });
check((await callDocs("list_attachments", { subject: "list://SMK/Smoke milestone" })).length === 0, "detach removes it from the milestone");

// GitHub (GH-6): the PR tools are listed; SMK has no repo, so linking one is refused with how to set it.
const GITHUB_TOOLS = ["link_pull_request", "unlink_pull_request"];
check(GITHUB_TOOLS.every((n) => toolNames.includes(n)), "/mcp lists GitHub's tools");
await callDocs("link_pull_request", { task: "SMK-1", pull_request: "acme/web#1" }, "VALIDATION");

// Tasks blocks (DOCS-19): a page lists tasks from a filter and by ref, resolved by get_doc as the reader; a bad key is refused on save.
const taskPage = await callDocs("create_doc", {
  collection: "smk",
  title: "Smoke task list",
  content: "# Work\n\n```tasks\nspace: SMK\ninclude_closed: true\nparent: none\nid: smk-tasks\n```\n\n```tasks\nids: [SMK-1, SMK-999]\n```\n",
});
const taskBlocks = (await callDocs("get_doc", { doc: taskPage.uri })).blocks;
check(
  taskBlocks?.[0]?.id === "smk-tasks" && taskBlocks[0].total >= 2 && taskBlocks[0].tasks.some((t) => t.ref === "SMK-1" && t.priority === "high"),
  "get_doc resolves a tasks block's filter to its tasks",
);
check(taskBlocks?.[1]?.total === 1 && taskBlocks[1].missing?.join(",") === "SMK-999", "get_doc lists a tasks block's refs, with missing ones");
await callDocs("update_doc", { doc: taskPage.uri, append: "```tasks\nowner: me\n```" }, "VALIDATION");

// Diagrams (DIAG-4): create one with nodes and an edge, add to it with ops, read it back as an outline.
const DIAGRAM_TOOLS = ["get_diagram", "create_diagram", "edit_diagram"];
check(DIAGRAM_TOOLS.every((n) => toolNames.includes(n)), "/mcp lists Diagram's tools");
const diagram = await callDocs("create_diagram", {
  collection: "smk",
  title: "Smoke system",
  nodes: [
    { id: "api", label: "API", kind: "service", links: ["task://SMK-1", "file://packages/scaffold-server"] },
    { id: "db", label: "Database", kind: "database" },
  ],
  edges: [{ id: "api-db", from: "api", to: "db", label: "SQL", kind: "writes" }],
});
check(diagram.uri === "doc://smk/smoke-system" && diagram.version === 1, "create_diagram creates a diagram doc");
const diagramEdit = await callDocs("edit_diagram", {
  doc: diagram.uri,
  expected_version: 1,
  ops: [
    { op: "add_node", id: "web", label: "Web app", kind: "ui", links: ["task://SMK-404"] },
    { op: "add_edge", id: "web-api", from: "web", to: "api", label: "HTTP /api", kind: "calls" },
  ],
});
check(diagramEdit.version === 2 && diagramEdit.summary === "added node Web app; connected Web app to API", "edit_diagram applies ops and says what changed");
await callDocs("edit_diagram", { doc: diagram.uri, expected_version: 1, ops: [{ op: "remove_node", id: "db" }] }, "CONFLICT");
const outlineRes = await client.callTool({ name: "get_diagram", arguments: { doc: diagram.uri } });
const outlineText = outlineRes.content[0].text;
console.log(`\n▶ get_diagram\n${outlineText}`);
check(
  !outlineRes.isError &&
    outlineText.startsWith("Diagram: Smoke system (doc://smk/smoke-system), version 2, 3 nodes, 2 edges") &&
    outlineText.includes("api (service): API links: task://SMK-1, file://packages/scaffold-server") &&
    outlineText.includes("web (ui): Web app links: task://SMK-404 (missing)") &&
    outlineText.includes("web -> api : HTTP /api (calls) [edge web-api]"),
  "get_diagram returns the outline, with links readable and missing ones flagged",
);
check((await callDocs("get_doc", { doc: diagram.uri })).outline === outlineText, "get_doc on a diagram includes the same outline");

// Mermaid (DIAG-5): import a flowchart with create_diagram, export it with get_diagram.
const imported = await callDocs("create_diagram", { collection: "smk", title: "Smoke flowchart", mermaid: "flowchart LR\n  subgraph srv[Server]\n    api[API]\n  end\n  web[Web app] -->|HTTP /api| api\n  api --> db[(Database)]" });
check(imported.uri === "doc://smk/smoke-flowchart" && imported.summary === "added group Server; added nodes API, Web app, Database; connected Web app to API, API to Database", "create_diagram imports a Mermaid flowchart");
const mermaidRes = await client.callTool({ name: "get_diagram", arguments: { doc: imported.uri, format: "mermaid" } });
const mermaidText = mermaidRes.content[0].text;
console.log(`\n▶ get_diagram (mermaid)\n${mermaidText}`);
check(
  !mermaidRes.isError && mermaidText.startsWith("flowchart TD\n") && mermaidText.includes('subgraph srv["Server"]') && mermaidText.includes('db[("Database")]') && mermaidText.includes('web -->|"HTTP /api"| api'),
  "get_diagram exports the diagram as Mermaid",
);
await callDocs("create_diagram", { collection: "smk", title: "Bad flowchart", mermaid: "flowchart TD\n  a --> b\n  style a fill:#f00" }, "VALIDATION");

// Page-owned diagrams (DOCS-18): create_diagram with `page` appends the embed; get_doc resolves the
// block and lists the page's diagrams; list_docs leaves the diagram out of the tree.
const designPage = await callDocs("create_doc", { collection: "smk", title: "Smoke design", content: "# Smoke design\n\n## Flow" });
const owned = await callDocs("create_diagram", { page: designPage.uri, title: "Flow", expected_version: designPage.version, nodes: [{ id: "a", label: "Alpha" }] });
check(owned.uri === "doc://smk/smoke-design-flow" && owned.owner === designPage.uri && owned.page_version === designPage.version + 1, "create_diagram with page creates a diagram the page owns");
const designRead = await callDocs("get_doc", { doc: designPage.uri });
check(designRead.blocks?.[0]?.kind === "diagram" && designRead.blocks[0].owned === true && designRead.blocks[0].nodes === 1 && designRead.diagrams?.[0]?.used === true, "get_doc resolves the page's diagram block and lists its diagrams");
const smkTree = await callDocs("list_docs", { collection: "smk" });
check(!JSON.stringify(smkTree).includes("smoke-design-flow"), "list_docs leaves a page's diagrams out of the tree");

// What else the HTTP server does on the same database: custom prompts, request_upload's one-time
// URLs, evidence and the REST API the web UI reads.
try {
  {
    const remote = client;
    const callHttp = callOn(remote, "/mcp ");
    // Custom prompts (TASKER-21): defined with the scaffold CLI, listed by /mcp on the next request
    // (a server per request) and rendered with the given arguments.
    check(!(await remote.listPrompts()).prompts.some((p) => p.name === "triage_bug"), "no custom prompt yet");
    scaffoldCli(base, ["prompt", "set", "triage_bug", "--title", "Triage a bug", "--arg", "task:Task ref:required", "--file", "-"], "Triage {{task}}: reproduce, label, prioritise.");
    const customPrompt = (await remote.listPrompts()).prompts.find((p) => p.name === "triage_bug");
    check(customPrompt?.arguments?.[0]?.name === "task" && customPrompt.arguments[0].required === true, "/mcp lists the custom prompt with its argument on the next request");
    const triageText = (await remote.getPrompt({ name: "triage_bug", arguments: { task: "SMK-1" } })).messages[0].content.text;
    check(triageText === "Triage SMK-1: reproduce, label, prioritise.", "the custom prompt renders its body");
    scaffoldCli(base, ["prompt", "delete", "triage_bug"]);
    // Uploads (DOCS-6): request_upload's curl command, run as an agent would, in the file's directory.
    const { uploads } = await callHttp("request_upload", { files: [{ filename: "smoke shot.png" }] });
    check(uploads[0].upload_url.startsWith(`${base}/api/uploads/upl_`), "request_upload returns an upload URL on this server");
    let out;
    if (process.platform === "win32") {
      // The command is for a POSIX shell (Git Bash or WSL on Windows); send the same PUT with fetch instead.
      console.log("(win32: the curl command is for a POSIX shell; sending the PUT with fetch)");
      out = await (await fetch(uploads[0].upload_url, { method: "PUT", body: readFileSync(join(scratch, "smoke shot.png")) })).json();
    } else {
      out = JSON.parse(execSync(uploads[0].command, { cwd: scratch, encoding: "utf8", shell: "/bin/sh" }));
    }
    check(out.status === "ready" && out.width === 1 && out.uri === uploads[0].uri, "the upload command stores the file");
    const shot = await fetch(`${base}${out.content_url}`, { headers: authHeaders });
    check(shot.ok && (await shot.arrayBuffer()).byteLength === out.size_bytes, "the uploaded file is served");
    const again = await fetch(uploads[0].upload_url, { method: "PUT", body: "x" });
    check(again.status === 409, "an upload URL works once");

    // Evidence (TASKER-37): screenshots requested, recorded while still pending, then uploaded.
    const {
      created: [evTask],
    } = await callHttp("create_tasks", { space: "SMK", tasks: [{ title: "Show the login form" }] });
    const shots = (await callHttp("request_upload", { files: [{ filename: "smoke shot.png" }, { filename: "smoke shot.png", title: "after" }] })).uploads;
    const evidence = await callHttp("add_evidence", {
      task: evTask.ref,
      title: "Login form renders",
      sections: [
        { kind: "before_after", before: [{ asset: shots[0].uri }], after: [{ asset: shots[1].uri, caption: "with the form" }] },
        { kind: "test_run", command: "npm test", passed: true, summary: "3 passed", output: "ok 1\nok 2\nok 3\n" },
        { kind: "note", markdown: "Checked by the smoke test." },
        { kind: "link", url: `task://${evTask.ref}` },
      ],
    });
    check(evidence.sections[0].after[0].status === "pending", "add_evidence takes pending uploads");
    await callHttp("add_evidence", { task: evTask.ref, title: "x", sections: [{ kind: "images", images: [{ asset: asset.uri }] }] }, "VALIDATION");
    for (const shot of shots) {
      if (process.platform === "win32") await fetch(shot.upload_url, { method: "PUT", body: readFileSync(join(scratch, "smoke shot.png")) });
      else execSync(shot.command, { cwd: scratch, encoding: "utf8", shell: "/bin/sh" });
    }
    const withEvidence = await callHttp("get_task", { task: evTask.ref });
    const shown = withEvidence.evidence?.[0];
    check(shown?.id === evidence.id && withEvidence.evidence_count === 1, "get_task shows the evidence");
    check(shown.sections[0].before[0].status === "ready" && shown.sections[0].after[0].status === "ready", "the evidence's screenshots are ready once uploaded");
    check(withEvidence.recent_activity.some((e) => e.action === "evidence_added" && e.summary.includes("1 before/after, 1 test run (passed), 1 note, 1 link")), "add_evidence is in the task's history");
    await remote.close();

    // A request without a token is refused: every request is authenticated (decisions.md D87).
    check((await fetch(`${base}/api/collections`)).status === 401, "a request without a token is a 401");
    const content = await fetch(`${base}${asset.content_url}`, { headers: { ...authHeaders, Range: "bytes=3-" } });
    check(content.status === 206 && (await content.text()) === "1 - smoke\n" && content.headers.get("etag") === `"${asset.sha256}"`, `GET ${asset.content_url} serves a range with its ETag`);
    const res = await fetch(`${base}/api/collections`, { headers: authHeaders });
    const rest = await res.json();
    check(res.ok && rest.map((c) => c.key).join(",") === "smk", "GET /api/collections lists it");
    const docsRes = await fetch(`${base}/api/collections/smk/docs/smoke-overview`, { headers: authHeaders });
    check(docsRes.ok && (await docsRes.json()).version === 2, "GET /api/collections/smk/docs/smoke-overview reads the page");
    const searchRes = await fetch(`${base}/api/docs/search?q=once+more`, { headers: authHeaders });
    check(searchRes.ok && (await searchRes.json()).results[0]?.uri === "doc://smk/runbook", "GET /api/docs/search finds the page");
    const sectionRes = await fetch(`${base}/api/collections/smk/docs/runbook?section=rollback-2`, { headers: authHeaders });
    check(sectionRes.ok && (await sectionRes.json()).section?.slug === "rollback-2", "GET ...?section= reads one section");
  }
  await main.stop();

  // The module filter (DOCS-11): SCAFFOLD_MCP_MODULES=tasker hides Docs' tools on /mcp, with every
  // module still loaded: get_task still shows the task's attachment.
  const narrow = await startHttpServer({ SCAFFOLD_MCP_MODULES: "tasker" });
  try {
    const filtered = await connectHttp(narrow.base, "smoke-filtered");
    const names = (await filtered.listTools()).tools.map((t) => t.name);
    check(names.includes("get_overview") && !names.some((n) => [...DOCS_TOOLS, ...DIAGRAM_TOOLS].includes(n)), "\nSCAFFOLD_MCP_MODULES=tasker hides Docs' and Diagram's tools on /mcp");
    const filteredTask = JSON.parse((await filtered.callTool({ name: "get_task", arguments: { task: "SMK-1" } })).content[0].text);
    check(filteredTask.attachments?.length === 1, "with Docs still loaded, get_task shows the task's attachment");
    await filtered.close();
  } finally {
    await narrow.stop();
  }
} finally {
  await main.stop();
  rmSync(scratch, { recursive: true, force: true });
}

// An unknown module name stops the server at startup, naming the valid modules.
const bad = spawnSync(process.execPath, [httpEntry], { env: { ...process.env, SCAFFOLD_HOST: "127.0.0.1", SCAFFOLD_PORT: "0", SCAFFOLD_MCP_MODULES: "tasker,dcos" }, encoding: "utf8", input: "", timeout: 20_000 });
check(bad.status === 1 && bad.stderr.includes('"dcos"') && bad.stderr.includes("Valid modules: tasker, docs, diagram, github, runner."), "an unknown SCAFFOLD_MCP_MODULES name fails at startup");
