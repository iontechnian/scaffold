// Makes `sqlite-fixture/` (tasker.db and its blobs) for import-sqlite.test.ts with the last build
// that had SQLite (500a9e4, main just before PLAT-14 removed it), so the test copies a database
// written by real SQLite-era code, not one made up for the test. Not run by the tests.
//
// 1. A checkout of 500a9e4 with `npm ci` (better-sqlite3 needs to build) and `npm run build`.
// 2. In it: `SCAFFOLD_DATABASE_URL=sqlite:<out>/tasker.db node packages/tasker-mcp/scripts/smoke.mjs`
//    (spaces, tasks, comments, personas, docs, assets and their blobs in <out>/blobs, diagrams, evidence, uploads...).
// 3. `SCAFFOLD_DATABASE_URL=sqlite:<out>/tasker.db node <this file> <checkout>` adds what the smoke
//    test doesn't touch: tokens, a playbook, a process setting, a custom prompt, custom fields and
//    their values, checklist items, a saved view, runners with assigned spaces, runs with stages and
//    decisions, and a sandbox definition. (The GitHub tables stay empty: filling them needs GitHub.)
// 4. Copy <out>/tasker.db (as sqlite-fixture/tasker.sqlite, since *.db is git-ignored) and <out>/blobs (without blobs/tmp) (not content-url.key).
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const checkout = resolve(process.argv[2] ?? ".");
const { openServer } = await import(pathToFileURL(join(checkout, "packages/scaffold-server/dist/modules.js")).href);
const svc = await openServer({ actor: { id: "admin", kind: "human", display_name: "Admin" } });
const s = svc.services;

await s.tokens.createToken({ actor: "alice", kind: "human", role: "admin", display_name: "Alice" });
await s.tokens.createToken({ actor: "alice-bot", kind: "agent", role: "member", owner: "alice", label: "laptop" });
await s.playbooks.setPlaybook({ name: "review", space: "SMK", body: "Review carefully." });
await s.processSettings.setProcessSetting({ name: "evidence_required_for_review", value: true, space: "SMK" });
await s.customPrompts.setPrompt({ name: "triage", body: "Triage {{task}}", arguments: [{ name: "task", description: "Task ref", required: true }] });

await s.fields.createField({ space: "SMK", name: "Effort", type: "number", description: "Story points" });
await s.fields.createField({ space: "SMK", name: "Area", type: "select", options: ["Backend", "Frontend"] });
await s.taskWrites.updateTask({ task: "SMK-1", fields: { Effort: 3, Area: "Backend" } });
await s.checklists.editChecklist({ task: "SMK-2", add: ["Routes drafted", "Validation added", "Tests pass"] });
await s.views.createView({ name: "High priority", space: "SMK", filters: { priority: ["high"] } });

const runnerToken = await s.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member", owner: "alice", label: "sandbox" });
const runner = await svc.authenticate(runnerToken.token);
await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
await s.runnerSpaces.assign("sandbox-1", "SMK");
const run = await runner.services.runs.open("sandbox-1", { task: "SMK-3" });
await runner.services.runStages.start(run.id, { stage: "prepare", status: "succeeded" });
const build = await runner.services.runStages.start(run.id, { stage: "build", session: "sess-1", model: "claude-opus-4-5" });
await runner.services.runStages.update(run.id, build.id, { status: "succeeded", summary: "built" });
await runner.services.runDecisions.record(run.id, { point: "merge_conflict", decision: "park", reason: "needs the person" });
await runner.services.runs.update(run.id, { status: "parked", reason: "needs the person" });
await s.sandboxes.create(s, { name: "box", settings: { concurrency: 2, build_model: "sonnet", retry_limit: 1 } });

await svc.close?.();
console.log("fixture filled");
