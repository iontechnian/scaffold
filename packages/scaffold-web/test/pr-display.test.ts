import { describe, expect, it } from "vitest";
import { prBadgeState, prSummaryTitle, pullRequestInput, stillListed, unlinkConfirmText } from "../src/task-pull-requests/pr-display";

describe("PR display (GH-12)", () => {
  it("shows an open draft as draft, and every other PR by its state", () => {
    expect(prBadgeState({ state: "open", draft: true })).toBe("draft");
    expect(prBadgeState({ state: "open", draft: false })).toBe("open");
    expect(prBadgeState({ state: "merged", draft: true })).toBe("merged");
    expect(prBadgeState({ state: "closed", draft: false })).toBe("closed");
  });

  it("titles a card badge by count, state and checks", () => {
    expect(prSummaryTitle({ count: 1, state: "merged", checks: null })).toBe("Pull request: Merged");
    expect(prSummaryTitle({ count: 3, state: "open", checks: "failing" })).toBe("3 pull requests · most active: Open, checks failing");
  });

  it("warns that an auto-linked PR stays unlinked across syncs", () => {
    expect(unlinkConfirmText({ number: 42, linked: "auto" }, "WEB-1")).toMatch(/^Unlink PR #42 from WEB-1\? .*syncing from GitHub won't link it again/);
    expect(unlinkConfirmText({ number: 42, linked: "manual" }, "WEB-1")).toBe("Unlink PR #42 from WEB-1? You can link it again by hand.");
  });

  it("takes #42 as 42 and leaves other forms as typed, trimmed", () => {
    expect(pullRequestInput(" #42 ")).toBe("42");
    expect(pullRequestInput("acme/web#42")).toBe("acme/web#42");
    expect(pullRequestInput("https://github.com/acme/web/pull/42")).toBe("https://github.com/acme/web/pull/42");
  });

  it("keeps an unlinked PR hidden while a stale reread still lists it, and lets it go once one doesn't", () => {
    const hidden = new Set(["github-pr://acme/web/42"]);
    expect(stillListed(hidden, [{ uri: "github-pr://acme/web/42" }, { uri: "github-pr://acme/web/43" }])).toBe(hidden);
    expect(stillListed(hidden, [{ uri: "github-pr://acme/web/43" }]).size).toBe(0);
    expect(stillListed(hidden, undefined).size).toBe(0);
    const none = new Set<string>();
    expect(stillListed(none, [])).toBe(none);
  });
});
