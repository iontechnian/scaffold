import { describe, expect, it } from "vitest";
import { currentStage, prLabel, shortId, splitOpenRuns, tokenCount, usageLabel } from "../src/runs/run-display";

const usage = (n: Partial<Record<"input_tokens" | "output_tokens" | "cache_read_tokens" | "cache_write_tokens" | "cost_usd", number>>) => ({ input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0, ...n });
const stage = (seq: number, status: "running" | "succeeded" | "failed" | "skipped") => ({ seq, status }) as never;

describe("run display", () => {
  it("formats token counts and usage, picking the unit after rounding", () => {
    expect(tokenCount(950)).toBe("950");
    expect(tokenCount(12_345)).toBe("12.3k");
    expect(tokenCount(999_999)).toBe("1.0M");
    expect(usageLabel(usage({}))).toBeNull();
    expect(usageLabel(usage({ input_tokens: 10_000, output_tokens: 2_300, cost_usd: 0.4249 }))).toBe("12.3k tokens · $0.42");
  });

  it("names the current stage, a PR and a session", () => {
    expect(currentStage({ stages: [] })).toBeNull();
    expect(currentStage({ stages: [stage(1, "succeeded"), stage(2, "running")] })).toMatchObject({ seq: 2 });
    expect(currentStage({ stages: [stage(1, "succeeded"), stage(2, "failed")] })).toMatchObject({ seq: 2 });
    expect(prLabel("https://github.com/acme/web/pull/42")).toBe("acme/web#42");
    expect(prLabel("https://example.com/x")).toBe("https://example.com/x");
    expect(shortId("0d6f3c1e-1111-2222-3333-444455556666")).toBe("0d6f3c1e…");
    expect(shortId("sess-1")).toBe("sess-1");
  });

  it("splits open runs into work and PRs waiting for the person", () => {
    const runs = [{ id: "a", status: "active" }, { id: "w", status: "waiting" }] as never[];
    const { working, waiting } = splitOpenRuns(runs);
    expect([working.map((r: any) => r.id), waiting.map((r: any) => r.id)]).toEqual([["a"], ["w"]]);
  });
});
