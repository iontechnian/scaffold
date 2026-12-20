#!/usr/bin/env node
// scripts/task/check.mjs [--postgres] [--ui] [--allow-main]   (run it inside the task's worktree)
//
// The checks docs/task-workflow.md asks for before a push, with short output: build, typecheck,
// the tests on SQLite, the tests on Postgres (when SCAFFOLD_TEST_DATABASE_URL or
// SANDBOX_POSTGRES_URL is set, or with --postgres, which starts compose.test.yaml if neither is),
// the MCP smoke test, and with --ui the Storybook build and story tests. One line per step; a
// failing step adds only its failing tests' report (or its error output). A failed build stops
// there; any other failure still runs the remaining steps, so one run shows everything to fix.
// Exit codes: see lib/report.mjs.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { errorLine, exec } from "./lib/exec.mjs";
import { git, mainRoot } from "./lib/repo.mjs";
import { fail, failed, main, ok, out, seconds, tail, usage } from "./lib/report.mjs";
import { failureReport, testCounts } from "./lib/vitest-summary.mjs";

const COMPOSE_TEST_URL = "postgres://tasker:tasker@127.0.0.1:55432/tasker_test";
/** Vitest's per-test and per-hook limits for the Postgres run (see where it runs). */
const PG_TEST_TIMEOUTS = ["--testTimeout=30000", "--hookTimeout=30000"];

await main("check", async () => {
  let args;
  try {
    args = parseArgs({
      options: { postgres: { type: "boolean", default: false }, ui: { type: "boolean", default: false }, "allow-main": { type: "boolean", default: false } },
    });
  } catch (e) {
    throw usage(`${e.message}; usage: check [--postgres] [--ui] [--allow-main]`);
  }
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
  const workspaces = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).workspaces.filter(
    (ws) => JSON.parse(readFileSync(join(root, ws, "package.json"), "utf8")).scripts?.test,
  );
  const runTests = (label, testEnv, vitestArgs = []) => {
    const t = Date.now();
    let passed = 0;
    const failing = [];
    for (const ws of workspaces) {
      const r = exec("npm", ["run", "test", "--silent", ...(vitestArgs.length ? ["--", ...vitestArgs] : [])], { cwd: join(root, ws), env: testEnv });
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

  // The SQLite run must not pick up a Postgres URL from the environment.
  const sqliteEnv = { ...env };
  for (const prefix of ["SCAFFOLD_", "TASKER_", "SCAFFOLD_DEFAULT_"]) delete sqliteEnv[`${prefix}TEST_DATABASE_URL`];
  runTests("test sqlite", sqliteEnv);

  const { readEnv } = await import(pathToFileURL(join(root, "packages/platform-core/dist/index.js")).href);
  let pgUrl = readEnv("TEST_DATABASE_URL")?.trim() || process.env.SANDBOX_POSTGRES_URL?.trim() || null;
  if (!pgUrl && args.values.postgres) {
    const t = Date.now();
    const r = exec("docker", ["compose", "-f", "compose.test.yaml", "up", "-d", "--wait"], { cwd: root });
    if (r.ok) {
      ok("postgres up", seconds(t));
      pgUrl = COMPOSE_TEST_URL;
    } else {
      failed("postgres up");
      problems.push("test postgres (no database)");
      details.push(`--- postgres up: set SCAFFOLD_TEST_DATABASE_URL, or start Docker for compose.test.yaml\n${tail(r.out, 10)}`);
    }
  }
  // On Postgres every integration test migrates a fresh schema on a shared server, which under load
  // (another check, a busy host) outlasts vitest's 5 s default; SQLite keeps it, so a hang shows fast.
  if (pgUrl) runTests("test postgres", { ...env, SCAFFOLD_TEST_DATABASE_URL: pgUrl }, PG_TEST_TIMEOUTS);
  else if (!args.values.postgres) out("skip  test postgres (no SCAFFOLD_TEST_DATABASE_URL or SANDBOX_POSTGRES_URL; --postgres starts compose.test.yaml)");

  const dir = mkdtempSync(join(tmpdir(), "scaffold-smoke-"));
  try {
    step("smoke test", "node", ["packages/tasker-mcp/scripts/smoke.mjs"], { extraEnv: { SCAFFOLD_DATABASE_URL: `sqlite:${join(dir, "smoke.db")}` } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  if (args.values.ui) {
    if (step("storybook build", "npm", ["run", "build-storybook", "-w", "@scaffold/storybook"], { extraEnv: { STORYBOOK_DISABLE_TELEMETRY: "1" } }))
      step("story tests", "npm", ["run", "test-stories", "-w", "@scaffold/storybook"], { lines: 80 });
  }

  if (problems.length) throw fail(`failed: ${problems.join("; ")}`, details.join("\n\n"));
  ok("check passed");
});
