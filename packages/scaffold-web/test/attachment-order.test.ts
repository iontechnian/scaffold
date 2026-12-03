import { describe, expect, it } from "vitest";
import { inOrder, moveById, sameOrder } from "../src/task-attachments/attachment-order";

describe("moveById", () => {
  it("moves an attachment to the place of the one it was dropped on", () => {
    expect(moveById(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveById(["a", "b", "c", "d"], "d", "a")).toEqual(["d", "a", "b", "c"]);
  });
  it("moves the dragged attachment even when the list was re-sorted during the drag", () => {
    // Dragged "b" (second at dragstart) onto "d"; a live tick re-sorted the list meanwhile.
    expect(moveById(["d", "c", "b", "a"], "b", "d")).toEqual(["b", "d", "c", "a"]);
  });
  it("leaves the order alone when either attachment is gone, or for no move", () => {
    expect(moveById(["a", "b"], "a", "gone")).toEqual(["a", "b"]);
    expect(moveById(["a", "b"], "gone", "a")).toEqual(["a", "b"]);
    expect(moveById(["a", "b"], "b", "b")).toEqual(["a", "b"]);
  });
});

describe("inOrder", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("keeps the list as it is without an order", () => expect(inOrder(list, null).map((x) => x.id)).toEqual(["a", "b", "c"]));
  it("sorts by the order and puts ones it doesn't name (added meanwhile) last", () => {
    expect(inOrder([...list, { id: "new" }], ["c", "a", "b"]).map((x) => x.id)).toEqual(["c", "a", "b", "new"]);
  });
});

it("sameOrder compares orders", () => {
  expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
  expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
  expect(sameOrder(["a"], ["a", "b"])).toBe(false);
});
