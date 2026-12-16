// start and ship end to end, against a scratch repo with a bare `origin` and a fake `gh` on PATH.
// Linux and macOS only (the fake gh is a shell shim); the logic they share is unit-tested.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const script = (name) => join(here, "..", `${name}.mjs`);

test("start a first build, ship it, then start and ship a follow-up", { skip: process.platform === "win32" }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "task-scripts-"));
  try {
    const sh = (cwd, cmd, ...args) => {
      const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
      assert.equal(r.status, 0, `${cmd} ${args.join(" ")}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const origin = join(tmp, "origin.git");
    const repo = join(tmp, "repo");
    sh(tmp, "git", "init", "--quiet", "--bare", "-b", "main", origin);
    sh(tmp, "git", "clone", "--quiet", origin, repo);
    for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) sh(repo, "git", "config", k, v);
    writeFileSync(join(repo, ".gitignore"), ".worktrees/\n");
    sh(repo, "git", "add", ".");
    sh(repo, "git", "commit", "--quiet", "-m", "init");
    sh(repo, "git", "push", "--quiet", "origin", "HEAD:main");

    const bin = join(tmp, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${join(here, "fake-gh.mjs")}" "$@"\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const ghState = join(tmp, "gh.json");
    writeFileSync(ghState, JSON.stringify({ prs: [] }));
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_GH_STATE: ghState };
    const run = (name, ...args) => spawnSync(process.execPath, [script(name), ...args], { cwd: repo, env, encoding: "utf8" });
    const wt = join(repo, ".worktrees", "RUN-2");
    const branch = "RUN-2-task-scripts-start-check-and-ship";

    // Wrong arguments, then a first build.
    assert.equal(run("start", "RUN-2").status, 2);
    let r = run("start", "RUN-2", "--title", "Task scripts: start, check and ship", "--no-build");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /ok {4}ready RUN-2 \(first build; branch RUN-2-task-scripts-start-check-and-ship;/);
    assert.equal(sh(wt, "git", "rev-parse", "--abbrev-ref", "HEAD"), branch);

    // A second start stops: the worktree is there.
    r = run("start", "RUN-2", "--title", "x", "--no-build");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /^start: \.worktrees\/RUN-2 already exists/m);

    // ship: nothing committed yet, then uncommitted changes, then the real thing.
    const body = join(tmp, "body.md");
    writeFileSync(body, "Summary.\n");
    assert.match(run("ship", "RUN-2", "--body-file", body).stderr, /no commits beyond origin\/main/);
    writeFileSync(join(wt, "a.txt"), "a\n");
    assert.match(run("ship", "RUN-2", "--body-file", body).stderr, /uncommitted changes/);
    sh(wt, "git", "add", ".");
    sh(wt, "git", "commit", "--quiet", "-m", "RUN-2: a");
    assert.equal(run("ship", "RUN-2").status, 2); // a first build needs a body
    // ship refuses to run from inside the worktree it removes, and check from the main checkout.
    r = spawnSync(process.execPath, [script("ship"), "RUN-2", "--body-file", body], { cwd: wt, env, encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /run ship from the main checkout/);
    r = run("check");
    assert.equal(r.status, 2);
    assert.match(r.stderr, /this is the main checkout/);
    r = run("ship", "RUN-2", "--body-file", body);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim().split("\n").pop(), "https://github.com/acme/repo/pull/1");
    assert.ok(!existsSync(wt));
    const [pr] = JSON.parse(readFileSync(ghState, "utf8")).prs;
    assert.equal(pr.title, "RUN-2: Task scripts: start, check and ship");
    assert.equal(pr.body, "Summary.\n\nTask: RUN-2\n");
    assert.equal(sh(origin, "git", "rev-parse", branch), sh(repo, "git", "rev-parse", branch));

    // Follow-up: a first-build start stops; --follow-up resets the local branch to origin's.
    assert.match(run("start", "RUN-2", "--title", "x", "--no-build").stderr, /rerun with --follow-up/);
    r = run("start", "RUN-2", "--follow-up", "--no-build");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /follow-up build of PR #1/);
    writeFileSync(join(wt, "b.txt"), "b\n");
    sh(wt, "git", "add", ".");
    sh(wt, "git", "commit", "--quiet", "-m", "RUN-2: b");
    r = run("ship", "RUN-2");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /PR #1 updated/);
    assert.equal(JSON.parse(readFileSync(ghState, "utf8")).prs.length, 1);

    // Once the PR is merged, neither script touches the branch again.
    const s = JSON.parse(readFileSync(ghState, "utf8"));
    s.prs[0].state = "MERGED";
    writeFileSync(ghState, JSON.stringify(s));
    r = run("start", "RUN-2", "--follow-up", "--no-build");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /is merged: a finished branch/);

    // Even once the merged branch is deleted, the PR's title still stops a new first build.
    sh(repo, "git", "push", "--quiet", "origin", "--delete", branch);
    sh(repo, "git", "branch", "-D", branch);
    r = run("start", "RUN-2", "--title", "Task scripts: start, check and ship", "--no-build");
    assert.equal(r.status, 3);
    assert.match(r.stderr, /PR #1 .* is merged/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
