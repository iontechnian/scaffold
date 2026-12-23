// RUN-28: a follow-up build once rebased its branch onto main (SCAFF-37), and `ship`, which never
// force-pushes, couldn't push it. The build, follow-up and merge-conflict prompts say to merge main
// in and never rewrite pushed commits; the check stage reports a branch that has diverged from its
// origin copy before the full check and sends it to a checks follow-up to merge back in.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mergeConflictCase } from "../src/decisions/merge-conflict.js";
import { MERGE_NOT_REBASE, RUNNER_OWNS, buildPrompt } from "../src/prompts/build-prompt.js";
import { followUpPrompt } from "../src/prompts/follow-up-prompt.js";
import { ScriptsRepo } from "../src/repo/scripts-repo.js";
import { divergedNote } from "../src/run/check-stage.js";
import { harness, stageLines, type Harness } from "./harness.js";

describe("the merge-not-rebase rule in the prompts", () => {
  it("is in RUNNER_OWNS, so in the build prompt and every follow-up prompt", () => {
    expect(MERGE_NOT_REBASE).toContain("git merge origin/main");
    expect(MERGE_NOT_REBASE).toMatch(/never rebase, reset or amend/);
    expect(RUNNER_OWNS).toContain(MERGE_NOT_REBASE);
    const build = buildPrompt({ ref: "WEB-1", worktree: "/r/.worktrees/WEB-1", branch: "WEB-1-x", description: null, bodyFile: "/s/pr.md", briefing: null });
    expect(build).toContain(MERGE_NOT_REBASE);
    for (const reason of [
      { kind: "check", output: "FAIL tests" },
      { kind: "ci", pr: "https://x/pull/1", summary: "CI red: test" },
      { kind: "changes-requested", pr: "https://x/pull/1", since: "2026-12-01T00:00:00Z" },
      { kind: "findings", pr: "https://x/pull/1", effort: "low", findings: [] },
      { kind: "upheld", findings: [] },
      { kind: "interrupted" },
    ] as const)
      expect(followUpPrompt(reason, "/r/.worktrees/WEB-1"), reason.kind).toContain(MERGE_NOT_REBASE);
  });

  it("is in the merge-conflict decision's guide", () => {
    const c = mergeConflictCase({ ref: "WEB-1", title: "Login", description: null }, "/r/.worktrees/WEB-1", ["src/a.ts"], { ours: "", theirs: "", conflict: "" });
    expect(c.guide).toContain(MERGE_NOT_REBASE);
  });
});

describe("a branch diverged from its origin copy", () => {
  let h: Harness;
  afterEach(async () => {
    await h?.close();
  });

  it("fails the check before the full check runs, and the checks follow-up is told to merge origin/<branch> back in", async () => {
    h = await harness();
    h.repo.diverged.set("WEB-1", 2);
    const diverged = h.repo.divergedFromOrigin.bind(h.repo);
    // The follow-up's agent merges it back in.
    h.repo.divergedFromOrigin = async (ref: string) => {
      const n = await diverged(ref);
      h.repo.diverged.delete(ref);
      return n;
    };
    await h.runner.tick();
    const [run] = await h.svc.services.runs.listForTask({ task: "WEB-1" });
    expect(run!.status).toBe("waiting");
    expect(stageLines(run!)).toEqual(["prepare succeeded", "build succeeded", "check failed", "follow-up succeeded", "check succeeded", "review succeeded", "hand-off succeeded"]);
    expect(run!.stages[2]!.summary).toBe(
      "checks failed: the branch has diverged from origin/WEB-1-the-task (2 pushed commits missing), so it can't be pushed without force; merge origin/WEB-1-the-task back in",
    );
    expect(h.agents.buildRequests[1]!.prompt).toContain(divergedNote("WEB-1-the-task", 2));
    // The full check ran once, after the branch was mended.
    expect(h.repo.checked).toEqual(["WEB-1"]);
  });
});

describe("ScriptsRepo.divergedFromOrigin", () => {
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

  it("counts origin's commits HEAD lacks: 0 before the first push and when ahead, more after a rebase", () => {
    const dir = mkdtempSync(join(tmpdir(), "diverged-"));
    const origin = join(dir, "origin.git");
    const root = join(dir, "root");
    git(dir, "init", "--bare", "-q", origin);
    git(dir, "clone", "-q", origin, root);
    git(root, "commit", "-q", "--allow-empty", "-m", "base");
    git(root, "push", "-q", "origin", "HEAD:main");
    git(root, "worktree", "add", "-q", "-b", "WEB-1-x", join(root, ".worktrees", "WEB-1"));
    const wt = join(root, ".worktrees", "WEB-1");
    const repo = new ScriptsRepo(root);
    return (async () => {
      git(wt, "commit", "-q", "--allow-empty", "-m", "work");
      expect(await repo.divergedFromOrigin("WEB-1")).toBe(0);
      git(wt, "push", "-q", "origin", "WEB-1-x");
      git(wt, "commit", "-q", "--allow-empty", "-m", "more");
      expect(await repo.divergedFromOrigin("WEB-1")).toBe(0);
      // main moves on and the branch is rebased onto it: both pushed commits are rewritten.
      git(root, "commit", "-q", "--allow-empty", "-m", "main moved");
      git(root, "push", "-q", "origin", "HEAD:main");
      git(wt, "fetch", "-q", "origin");
      git(wt, "rebase", "-q", "--keep-empty", "origin/main");
      expect(await repo.divergedFromOrigin("WEB-1")).toBe(1);
      git(wt, "merge", "-q", "--no-edit", "origin/WEB-1-x");
      expect(await repo.divergedFromOrigin("WEB-1")).toBe(0);
    })();
  });
});
