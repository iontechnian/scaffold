// RUN-5: how the runner reads an active run's next step back from its recorded stages, which is
// also how it carries on after a restart (runner.md §5).
import { describe, expect, it } from "vitest";
import type { RunStageDTO } from "@scaffold/runner-core";
import { nextStep, retriesUsed } from "../src/run/next-step.js";

const usage = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0 };
let seq = 0;
const st = (spec: string, summary: string | null = null): RunStageDTO => {
  const [stage, status] = spec.split(" ") as [RunStageDTO["stage"], RunStageDTO["status"]];
  seq++;
  return { id: `rst_${seq}`, run_id: "run_1", seq, stage, status, session_id: null, model: null, summary, usage, started_at: "", updated_at: "", ended_at: null };
};
const next = (stages: RunStageDTO[], session: string | null = "ses-1", limit = 2) => nextStep({ stages, build_session_id: session }, limit);

describe("nextStep", () => {
  it("walks prepare, build, check, review and hand-off in order", () => {
    expect(next([])).toEqual({ kind: "prepare" });
    expect(next([st("prepare succeeded")])).toEqual({ kind: "build", resume: false });
    expect(next([st("prepare succeeded"), st("build succeeded")])).toEqual({ kind: "check" });
    expect(next([st("prepare succeeded"), st("build succeeded"), st("check succeeded")])).toEqual({ kind: "review", reReview: false });
    expect(next([st("build succeeded"), st("check succeeded"), st("review succeeded", "no findings (medium)")])).toEqual({ kind: "hand-off" });
    expect(next([st("review succeeded"), st("hand-off succeeded")])).toEqual({ kind: "finish-hand-off" });
  });

  it("closes a stage left running by a restart, then redoes it (resuming a build's session)", () => {
    const running = st("build running");
    expect(next([st("prepare succeeded"), running])).toEqual({ kind: "close-interrupted", stage: running });
    expect(next([st("prepare succeeded"), st("build skipped", "interrupted by a restart")])).toEqual({ kind: "build", resume: true });
    expect(next([st("prepare succeeded"), st("build skipped")], null)).toEqual({ kind: "build", resume: false });
    expect(next([st("check succeeded"), st("review failed", "1 finding (medium): x"), st("follow-up skipped")])).toEqual({ kind: "follow-up", reason: "interrupted" });
  });

  it("sends findings, failing checks and red CI to follow-ups until the retry limit, then parks", () => {
    expect(next([st("check succeeded"), st("review failed", "2 findings (medium): a; b")])).toEqual({ kind: "follow-up", reason: "findings" });
    expect(next([st("check failed", "checks failed: tests")])).toEqual({ kind: "follow-up", reason: "check" });
    expect(next([st("check failed", "CI red: test")])).toEqual({ kind: "follow-up", reason: "ci" });
    const two = [st("check failed", "CI red: test"), st("follow-up succeeded", "CI: fixed"), st("check failed", "checks failed: x"), st("follow-up succeeded", "checks: fixed"), st("check failed", "CI red: test")];
    expect(retriesUsed(two)).toBe(2);
    expect(next(two)).toMatchObject({ kind: "park", reason: expect.stringContaining("retry limit reached (2 follow-ups)"), stuck: { retryLimit: 2, summary: "CI red: test" } });
    expect("oversized" in next(two)).toBe(false);
  });

  it("doesn't count catching up with main or the person's changes, and each hand-off round starts afresh", () => {
    const stages = [
      st("check failed", "CI red: a"),
      st("follow-up succeeded", "CI: fixed"),
      st("check failed", "CI red: a"),
      st("follow-up succeeded", "CI: fixed"),
      st("check succeeded"),
      st("review succeeded"),
      st("hand-off succeeded"),
      st("follow-up succeeded", "catch-up: resolved"),
      st("follow-up succeeded", "changes requested: renamed"),
      st("check failed", "CI red: b"),
    ];
    expect(retriesUsed(stages)).toBe(0);
    expect(next(stages)).toEqual({ kind: "follow-up", reason: "ci" });
  });

  it("reviews again after a follow-up (low), but not after only a clean merge of main", () => {
    const base = [st("check succeeded"), st("review succeeded"), st("hand-off succeeded")];
    expect(next([...base, st("follow-up succeeded", "catch-up (clean): merged main without conflicts"), st("check succeeded")])).toEqual({ kind: "hand-off" });
    expect(next([...base, st("follow-up succeeded", "catch-up: resolved conflicts"), st("check succeeded")])).toEqual({ kind: "review", reReview: true });
    expect(next([st("check succeeded"), st("review failed", "1 finding (medium): x"), st("follow-up succeeded", "findings: fixed"), st("check succeeded")])).toEqual({ kind: "review", reReview: true });
  });

  it("parks when a stage fails for any other reason", () => {
    expect(next([st("prepare failed", "start: worktree exists")])).toEqual({ kind: "park", reason: "prepare failed: start: worktree exists", short: "prepare failed: the worktree couldn't be set up" });
    expect(next([st("check failed", "ship failed: rejected")])).toMatchObject({ kind: "park" });
    expect(next([st("check succeeded"), st("review failed", "review failed: agent error")])).toMatchObject({ kind: "park" });
    expect(next([st("build failed", "briefing: no; blocked: thin")])).toMatchObject({ kind: "park", reason: "build failed: briefing: no; blocked: thin" });
  });

  it("asks the oversized-task decision for a blocked build (RUN-6), but not for other failed builds", () => {
    expect(next([st("prepare succeeded"), st("build failed", "briefing: yes; blocked: Two tasks in one.")])).toMatchObject({ kind: "park", oversized: { kind: "blocked", summary: "Two tasks in one." } });
    expect(next([st("prepare succeeded"), st("build failed", "resumed; blocked: Still two.")])).toMatchObject({ oversized: { kind: "blocked", summary: "Still two." } });
    const crashed = next([st("prepare succeeded"), st("build failed", "briefing: no; agent error: error_max_turns")]);
    expect(crashed).toMatchObject({ kind: "park" });
    expect("oversized" in crashed).toBe(false);
  });

  it("closes a run whose build answered already_done, and gives a blocked build's park a short heading (RUN-29)", () => {
    expect(next([st("prepare succeeded"), st("build succeeded", "briefing: yes; already done: Its subtasks are merged.")])).toEqual({ kind: "already-done", summary: "Its subtasks are merged." });
    expect(next([st("prepare succeeded"), st("build succeeded", "resumed; already done: Merged.")])).toEqual({ kind: "already-done", summary: "Merged." });
    // A build that only mentions the words further in is built as usual.
    expect(next([st("prepare succeeded"), st("build succeeded", "briefing: no; Fixed what was already done: wrong")])).toEqual({ kind: "check" });
    // Only right after the runner's tag: a done answer's own text never closes the run.
    expect(next([st("prepare succeeded"), st("build succeeded", "briefing: yes; Added the route; already done: the migration was on main")])).toEqual({ kind: "check" });
    expect(next([st("prepare succeeded"), st("build failed", "briefing: yes; blocked: Two.")])).toMatchObject({ short: "build failed: the build agent answered blocked" });
  });

  it("resumes a stage a usage limit stopped, like one a restart did (RUN-26)", () => {
    const lim = "usage limit: You've hit your 5-hour limit · resets 2:40am (UTC)";
    expect(next([st("prepare succeeded"), st("build skipped", lim)])).toEqual({ kind: "build", resume: true });
    expect(next([st("build succeeded"), st("check succeeded"), st("review skipped", lim)])).toEqual({ kind: "review", reReview: false });
    expect(next([st("check succeeded"), st("review failed", "1 finding (medium): x"), st("follow-up skipped", lim)])).toEqual({ kind: "follow-up", reason: "interrupted" });
  });

  it("names the failed stage once in a park reason, and asks a question only for a decision left to the person (RUN-26)", () => {
    expect(next([st("check succeeded"), st("review failed", "the answer had no findings list")])).toEqual({ kind: "park", reason: "review failed: the answer had no findings list", short: "review failed: the review agent didn't finish" });
    // A summary an older runner wrote with the prefix already in it.
    expect(next([st("check succeeded"), st("review failed", "review failed: agent error")])).toEqual({ kind: "park", reason: "review failed: agent error", short: "review failed: the review agent didn't finish" });
    expect(next([st("check succeeded"), st("review failed")])).toEqual({ kind: "park", reason: "review failed: the review agent didn't finish", short: "review failed: the review agent didn't finish" });
    expect(next([st("review failed", "1 finding (low): x"), st("follow-up failed", "findings: disputed finding parked: \"x\": needs the person")])).toMatchObject({ kind: "park", question: true });
    expect(next([st("review failed", "1 finding (low): x"), st("follow-up failed", "findings: upheld finding(s) disputed again")])).toMatchObject({ kind: "park", question: true });
    expect(next([st("hand-off succeeded"), st("follow-up failed", "catch-up: decision park: main removed it")])).toMatchObject({ kind: "park", question: true });
    expect(next([st("review failed", "1 finding (low): x"), st("follow-up failed", "findings: agent error: error_max_turns")]).question).toBeUndefined();
  });

  it("resumes a follow-up a usage limit stopped with its own reason, counted once (review of PR #135)", () => {
    const lim = "usage limit: You've hit your 5-hour limit";
    const found = [st("check succeeded"), st("review failed", "1 finding (medium): x")];
    expect(next([...found, st("follow-up skipped", `findings: ${lim}`)])).toEqual({ kind: "follow-up", reason: "findings" });
    expect(next([st("check failed", "checks failed: tests"), st("follow-up skipped", `checks: ${lim}`)])).toEqual({ kind: "follow-up", reason: "check" });
    expect(next([st("check failed", "CI red: test"), st("follow-up skipped", `CI: ${lim}`)])).toEqual({ kind: "follow-up", reason: "ci" });
    expect(next([st("hand-off succeeded"), st("follow-up skipped", `changes requested: ${lim}`)])).toEqual({ kind: "follow-up", reason: "changes-requested" });
    expect(next([st("hand-off succeeded"), st("follow-up skipped", `catch-up: ${lim}`)])).toEqual({ kind: "follow-up", reason: "interrupted" });
    expect(retriesUsed([...found, st("follow-up skipped", `findings: ${lim}`), st("follow-up succeeded", "findings: fixed")])).toBe(1);
  });

  it("a build or follow-up agent's blocker asks the person (review of PR #135)", () => {
    expect(next([st("review failed", "1 finding (low): x"), st("follow-up failed", "findings: blocked: which wins?")])).toMatchObject({ kind: "park", question: true });
    // A blocked build asks the oversized point first; a park past the budget keeps the question.
    expect(next([st("prepare succeeded"), st("build failed", "briefing: no; blocked: which form?")])).toMatchObject({ kind: "park", question: true, oversized: { kind: "blocked" } });
  });
});
