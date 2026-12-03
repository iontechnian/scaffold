import { describe, expect, it } from "vitest";
import { diffLines, withContext } from "../src/components/docs/editor/line-diff";

const ops = (a: string, b: string) => diffLines(a, b).map((d) => (d.op === "skip" ? `~${d.count}` : `${d.op}${d.text}`));

describe("diffLines", () => {
  it("marks a changed line as removed then added, keeping the lines around it", () => {
    expect(ops("a\nb\nc", "a\nB\nc")).toEqual([" a", "-b", "+B", " c"]);
  });

  it("finds lines added and removed in the middle", () => {
    expect(ops("a\nb\nc\nd", "a\nc\nx\nd")).toEqual([" a", "-b", " c", "+x", " d"]);
  });

  it("handles empty texts", () => {
    expect(ops("", "a")).toEqual(["-", "+a"]);
    expect(ops("same", "same")).toEqual([" same"]);
  });
});

describe("withContext", () => {
  it("folds unchanged lines further than the context from a change", () => {
    const a = ["1", "2", "3", "4", "5", "6", "7"].join("\n");
    const b = a.replace("6", "six");
    const out = withContext(diffLines(a, b), 1).map((d) => (d.op === "skip" ? `~${d.count}` : `${d.op}${d.text}`));
    expect(out).toEqual(["~4", " 5", "-6", "+six", " 7"]);
  });
});
