import { describe, expect, it } from "vitest";
import { closeOnEscape, closeOnOutsidePress, type DropdownElement } from "../src/dropdown";

const inside = { node: "inside" };
function menu(open: boolean) {
  const summary = { focused: false, focus() { this.focused = true; } };
  const el: DropdownElement & { summary: typeof summary } = {
    open,
    summary,
    contains: (n) => n === inside,
    querySelector: () => summary,
  };
  return el;
}

describe("dropdown closing (SCAFF-13)", () => {
  it("closes an open menu on Escape and refocuses its toggle", () => {
    const m = menu(true);
    expect(closeOnEscape(m, "Escape")).toBe(true);
    expect(m.open).toBe(false);
    expect(m.summary.focused).toBe(true);
  });

  it("leaves other keys and a closed menu alone, so Escape still reaches what's behind it", () => {
    const open = menu(true);
    expect(closeOnEscape(open, "Enter")).toBe(false);
    expect(open.open).toBe(true);
    const closed = menu(false);
    expect(closeOnEscape(closed, "Escape")).toBe(false);
    expect(closed.summary.focused).toBe(false);
    expect(closeOnEscape(null, "Escape")).toBe(false);
  });

  it("closes on a press outside, not inside", () => {
    const m = menu(true);
    expect(closeOnOutsidePress(m, inside)).toBe(false);
    expect(m.open).toBe(true);
    expect(closeOnOutsidePress(m, { node: "elsewhere" })).toBe(true);
    expect(m.open).toBe(false);
    expect(closeOnOutsidePress(menu(false), {})).toBe(false);
  });
});
