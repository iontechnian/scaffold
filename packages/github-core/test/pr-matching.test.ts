// GH-5 (docs/suite/github.md §5, decisions.md D65): which tasks a pull request names. Refs count in the
// head branch and the title anywhere, and in the body only after a keyword; only the given keys count.
import { describe, expect, it } from "vitest";
import { bodyRefs, matchRefs, refsIn } from "../src/index.js";

const match = (pr: { head_branch?: string; title?: string; body?: string }, keys: string[]) =>
  matchRefs({ head_branch: pr.head_branch ?? "main", title: pr.title ?? "", body_refs: bodyRefs(pr.body ?? "") }, keys).map((r) => `${r.ref}@${r.source}`);

describe("refsIn", () => {
  it("finds refs in the branch names docs/task-workflow.md gives", () => {
    expect(refsIn("TASKER-15-folders-between-space-and-list")).toEqual(["TASKER-15"]);
    expect(refsIn("GH-5-pull-requests-and-their-links-to-tasks")).toEqual(["GH-5"]);
    expect(refsIn("feature/web-12-login")).toEqual(["WEB-12"]);
    expect(refsIn("WEB-007")).toEqual(["WEB-7"]);
  });

  it("needs a word boundary on both sides", () => {
    expect(refsIn("WEB-12a WEB-12_x web-1x _WEB-3")).toEqual([]);
    // A longer key is another key: XWEB-12 never names WEB-12.
    expect(match({ title: "XWEB-12 and WEB12-1" }, ["WEB"])).toEqual([]);
    expect(refsIn("WEB-12/APP-3,(DOCS-4)")).toEqual(["WEB-12", "APP-3", "DOCS-4"]);
    expect(refsIn("WEB-0 WEB-99999999999")).toEqual([]);
  });
});

describe("bodyRefs", () => {
  it("takes refs only after a keyword, as a list", () => {
    expect(bodyRefs("Task: WEB-12")).toEqual(["WEB-12"]);
    expect(bodyRefs("Closes WEB-1, WEB-2 and web-3")).toEqual(["WEB-1", "WEB-2", "WEB-3"]);
    expect(bodyRefs("fixes: WEB-4\nresolves `WEB-5` & task://WEB-6")).toEqual(["WEB-4", "WEB-5", "WEB-6"]);
    expect(bodyRefs("**Tasks:**\n- WEB-7\n- WEB-8\n\nNotes follow.")).toEqual(["WEB-7", "WEB-8"]);
  });

  it("ignores tasks a body mentions in passing", () => {
    expect(bodyRefs("Builds on WEB-9; follow-ups: WEB-10. Depends on WEB-11.")).toEqual([]);
    expect(bodyRefs("Fixes the login bug that WEB-12 found. Closes #42.")).toEqual([]);
    expect(bodyRefs("Subtask: WEB-13. Prefixes WEB-14")).toEqual([]);
    expect(bodyRefs("Closes WEB-15. See also WEB-16")).toEqual(["WEB-15"]);
  });
});

describe("matchRefs", () => {
  it("keeps only the given keys, in any case, each once with where it was first found", () => {
    expect(match({ head_branch: "WEB-1-login", title: "WEB-1: Login, and APP-2", body: "Closes WEB-3, DOCS-4" }, ["web", "APP"])).toEqual(["WEB-1@branch", "APP-2@title", "WEB-3@body"]);
  });

  it("matches nothing for keys that aren't given (an archived space's are left out by the caller)", () => {
    expect(match({ head_branch: "OLD-1-x", title: "OLD-2" }, ["WEB"])).toEqual([]);
    expect(match({ head_branch: "WEB-1" }, [])).toEqual([]);
  });
});
