import { describe, expect, it } from "vitest";
import { ActorScope, describeChanges, normalizeActorId, ScaffoldError } from "../src/index.js";

describe("ActorScope", () => {
  it("labels the actor and resolves \"me\"", () => {
    const scope = new ActorScope({ id: "reviewer", kind: "agent", display_name: "Reviewer" }, "claude-code");
    expect(scope.who).toBe("Reviewer");
    expect(scope.via).toBe("claude-code");
    expect(scope.ref(" Me ")).toBe("reviewer");
    expect(scope.ref("Elly Smith")).toBe("elly-smith");
    expect(new ActorScope({ id: "elly", kind: "human" }).who).toBe("elly");
  });

  it("rejects malformed actor ids with a hint", () => {
    expect(() => normalizeActorId("!bad")).toThrow(ScaffoldError);
  });
});

describe("describeChanges", () => {
  it("summarises field changes for activity entries", () => {
    expect(describeChanges({ status: ["To Do", "Done"], priority: [null, "high"], description: ["a", "b"], tags: [[], ["x", "y"]] })).toBe(
      "status To Do → Done; priority none → high; description edited; tags [] → [x, y]",
    );
  });
});
