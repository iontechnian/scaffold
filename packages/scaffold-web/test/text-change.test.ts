import { describe, expect, it } from "vitest";
import { textChange } from "../src/components/docs/editor/live/text-change";

const apply = (text: string, c: { from: number; to: number; insert: string }) => text.slice(0, c.from) + c.insert + text.slice(c.to);

describe("textChange", () => {
  it("is the smallest change between two texts", () => {
    const before = "a ![Uploading shot…](uploading:u1) b";
    const after = "a ![shot](asset://ast_1) b";
    const c = textChange(before, after);
    expect(apply(before, c)).toBe(after);
    expect(c.from).toBe(4);
    expect(c.to).toBe(before.length - "1) b".length);
  });

  it("handles insertions, deletions, repeats and no change", () => {
    for (const [a, b] of [["", "x"], ["x", ""], ["aaa", "aaaa"], ["abcabc", "abc"], ["same", "same"]] as const) expect(apply(a, textChange(a, b))).toBe(b);
    expect(textChange("same", "same")).toEqual({ from: 4, to: 4, insert: "" });
  });
});
