#!/usr/bin/env node
// scripts/task/check.mjs [--quick] [--ui] [--allow-main]   (run it inside the task's worktree)
//
// The checks docs/task-workflow.md asks for before a push, with short output: build, typecheck,
// the tests (on Postgres, decisions.md D86: SCAFFOLD_TEST_DATABASE_URL, else SANDBOX_POSTGRES_URL,
// else compose.test.yaml, which it starts), the MCP smoke test on a scratch schema of that
// database, and with --ui the Storybook build and story tests. One line per step; a failing step
// adds only its failing tests' report (or its error output). A failed build stops there; any other
// failure still runs the remaining steps, so one run shows everything to fix.
// --quick is a runner build agent's check (decisions.md D91): build, typecheck and the tests of
// only the workspaces the branch changes (committed or not, against origin/main), no smoke test;
// the runner's check stage runs the full check afterwards, one at a time.
// Exit codes: see lib/report.mjs.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { errorLine, exec } from "./lib/exec.mjs";
import { quickWorkspaces } from "./lib/quick-workspaces.mjs";
import { git, mainRoot } from "./lib/repo.mjs";
import { scratchSchema } from "./lib/scratch-schema.mjs";
import { fail, failed, main, ok, out, seconds, tail, usage } from "./lib/report.mjs";
import { failureReport, testCounts } from "./lib/vitest-summary.mjs";

const COMPOSE_TEST_URL = "postgres://tasker:tasker@127.0.0.1:55432/tasker_test";

await main("check", async () => {
  let args;
  try {
    args = parseArgs({
      options: { quick: { type: "boolean", default: false }, ui: { type: "boolean", default: false }, "allow-main": { type: "boolean", default: false } },
    });
  } catch (e) {
    throw usage(`${e.message}; usage: check [--quick] [--ui] [--allow-main]`);
  }
  const quick = args.values.quick;
  if (quick && args.values.ui) throw usage("--quick doesn't run the UI checks; leave --ui to the full check");
  const root = resolve(git(process.cwd(), ["rev-parse", "--show-toplevel"]));
  if (root === resolve(mainRoot()) && !args.values["allow-main"])
    throw usage("this is the main checkout, not a task's worktree: cd into .worktrees/<REF> first (--allow-main checks the main checkout on purpose)");
  const problems = [];
  const details = [];
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };

  // A step that runs one command; returns whether it passed.
  const step = (label, cmd, cmdArgs, { cwd = root, extraEnv = {}, lines = 40 } = {}) => {
    const t = Date.now();
    const r = exec(cmd, cmdArgs, { cwd, env: { ...env, ...extraEnv } });
    if (r.ok) ok(label, seconds(t));
    else {
      failed(label, seconds(t));
      problems.push(label);
      details.push(`--- ${label}\n${tail(r.out, lines)}`);
    }
    return r.ok;
  };

  if (!step("build", "npm", ["run", "build"])) {
    const r = details.pop();
    throw fail(`build failed: ${errorLine(r) ?? "see the output above"}`, r);
  }
  step("typecheck", "npm", ["run", "typecheck"], { lines: 60 });

  // Each workspace's tests on their own, so the report names the package and keeps only failures.
  const allWorkspaces = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).workspaces.filter(
    (ws) => JSON.parse(readFileSync(join(root, ws, "package.json"), "utf8")).scripts?.test,
  );
  const workspaces = quick ? quickWorkspaces(allWorkspaces, changedPaths(root)) : allWorkspaces;
  const runTests = (label, testEnv) => {
    const t = Date.now();
    let passed = 0;
    const failing = [];
    for (const ws of workspaces) {
      const r = exec("npm", ["run", "test", "--silent"], { cwd: join(root, ws), env: testEnv });
      const counts = testCounts(r.out);
      passed += counts?.passed ?? 0;
      if (!r.ok) {
        const name = ws.split("/").pop();
        failing.push(counts?.failed ? `${name} (${counts.failed} failed)` : name);
        details.push(`--- ${label}: ${name}\n${failureReport(r.out) ?? tail(r.out)}`);
      }
    }
    if (failing.length) {
      failed(label, `${failing.join(", ")}; ${passed} passed; ${seconds(t)}`);
      problems.push(`${label} in ${failing.join(", ")}`);
    } else ok(label, `${passed} tests in ${workspaces.length} packages, ${seconds(t)}`);
  };

  // The test database: the one the environment names, else compose.test.yaml's, started here.
  const { readEnv } = await import(pathToFileURL(join(root, "packages/platform-core/dist/index.js")).href);
  let pgUrl = readEnv("TEST_DATABASE_URL")?.trim() || process.env.SANDBOX_POSTGRES_URL?.trim() || null;
  if (!pgUrl) {
    const t = Date.now();
    const r = exec("docker", ["compose", "-f", "compose.test.yaml", "up", "-d", "--wait"], { cwd: root });
    if (r.ok) {
      ok("postgres up", seconds(t));
      pgUrl = COMPOSE_TEST_URL;
    } else {
      failed("postgres up");
      problems.push("tests (no database)");
      details.push(`--- postgres up: set SCAFFOLD_TEST_DATABASE_URL, or start Docker for compose.test.yaml\n${tail(r.out, 10)}`);
    }
  }
  const testEnv = { ...env, SCAFFOLD_TEST_DATABASE_URL: pgUrl ?? "" };
  if (!pgUrl) out("skip  test (no Postgres to run on)");
  else if (workspaces.length) runTests("test", testEnv);
  else out("skip  test (the branch changes no package with tests)");
  if (quick) {
    if (problems.length) throw fail(`failed: ${problems.join("; ")}`, details.join("\n\n"));
    return void ok("quick check passed", "the smoke test and the full check are the runner's");
  }

  if (pgUrl) {
    // An empty schema of the test database, and a data dir, both removed afterwards.
    const dir = mkdtempSync(join(tmpdir(), "scaffold-smoke-"));
    let scratch = null;
    try {
      scratch = await scratchSchema(root, pgUrl, "smoke");
      step("smoke test", "node", ["packages/tasker-mcp/scripts/smoke.mjs"], { extraEnv: { SCAFFOLD_DATABASE_URL: scratch.url, SCAFFOLD_DATA_DIR: dir } });
    } catch (e) {
      failed("smoke test");
      problems.push("smoke test");
      details.push(`--- smoke test: couldn't make a scratch schema: ${e.message}`);
    } finally {
      await scratch?.drop().catch(() => {});
      rmSync(dir, { recursive: true, force: true });
    }
  } else out("skip  smoke test (no Postgres to run on)");

  if (args.values.ui) {
    if (step("storybook build", "npm", ["run", "build-storybook", "-w", "@scaffold/storybook"], { extraEnv: { STORYBOOK_DISABLE_TELEMETRY: "1" } }))
      step("story tests", "npm", ["run", "test-stories", "-w", "@scaffold/storybook"], { lines: 80 });
  }

  if (problems.length) throw fail(`failed: ${problems.join("; ")}`, details.join("\n\n"));
  ok("check passed");
});

/** Files the worktree changes against its merge base with origin/main (commits, edits, new files), or null when that can't be read. */
function changedPaths(root) {
  const base = exec("git", ["merge-base", "origin/main", "HEAD"], { cwd: root });
  if (!base.ok) return null;
  const diff = exec("git", ["diff", "--name-only", base.stdout.trim()], { cwd: root });
  const untracked = exec("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root });
  if (!diff.ok || !untracked.ok) return null;
  return `${diff.stdout}\n${untracked.stdout}`.split("\n").map((l) => l.trim()).filter(Boolean);
}
