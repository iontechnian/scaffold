// TASKER-22: a live refresh must not overwrite a playbook draft with edits in it.
import { describe, expect, it } from "vitest";
import { draftFrom, followStored, isDirty, isStale } from "../src/playbook-draft";

describe("playbook draft", () => {
  it("follows a new stored text when there is no draft", () => {
    expect(followStored(draftFrom("v1"), "v2")).toEqual({ text: "v2", base: "v2" });
  });

  it("keeps a draft with edits when the stored text changes, and says it is stale", () => {
    const draft = { text: "my edits", base: "v1" };
    const next = followStored(draft, "v2");
    expect(next).toBe(draft);
    expect(isDirty(next, "v2")).toBe(true);
    expect(isStale(next, "v2")).toBe(true);
    expect(isStale(next, "v1")).toBe(false);
  });

  it("settles after its own save, whose stored text is the draft", () => {
    const next = followStored({ text: "my edits\n", base: "v1" }, "my edits");
    expect(next).toEqual({ text: "my edits", base: "my edits" });
    expect(isDirty(next, "my edits")).toBe(false);
  });
});
