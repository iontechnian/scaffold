// DIAG-3: frameGrowthCost counts what growing a group's frames would newly cover, outer frames included (D52).
import { describe, expect, it } from "vitest";
import { frameGrowthCost } from "../src/layout/frame-growth.js";
import { GroupTree } from "../src/layout/group-tree.js";
import type { Rect } from "../src/layout/rect.js";
import { diagram, node } from "./layout-helpers.js";

/** a in inner in outer, both frames padded tightly; o outside both, to the right at `ox`. */
function setup(ox: number) {
  const doc = diagram({ nodes: [node("a", "inner"), node("o")], groups: [{ id: "outer", label: "Outer" }, { id: "inner", label: "Inner", parent: "outer" }] });
  const placed = new Map<string, Rect>([["a", { x: 20, y: 40, w: 120, h: 56 }], ["o", { x: ox, y: 40, w: 120, h: 56 }]]);
  const frames = { inner: { x: 0, y: 0, w: 160, h: 116 }, outer: { x: -20, y: -40, w: 200, h: 176 } };
  return frameGrowthCost(["inner", "outer"], new GroupTree(doc), placed, frames);
}

describe("frameGrowthCost", () => {
  // A box at x 180..300 grows inner to 320 and outer, which pads inner's new frame, to 340.
  const box = { x: 180, y: 40, w: 120, h: 56 };

  it("is 0 for a box the frames already hold", () => {
    expect(setup(400)({ x: 20, y: 40, w: 100, h: 40 })).toBe(0);
  });

  it("is 0 when the grown frames stay clear of everything outside", () => {
    expect(setup(400)(box)).toBe(0);
  });

  it("counts an outsider only the outer frame's growth reaches, padding included", () => {
    // inner's growth (to 320, plus the 20 gap) stays clear of o at 345; outer's (to 340, plus 20) doesn't.
    expect(setup(345)(box)).toBe(1);
  });

  it("counts an outsider each frame grows over", () => {
    expect(setup(310)(box)).toBe(2);
  });
});
