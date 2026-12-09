import { describe, expect, it } from "vitest";
import { canManageGitHub } from "../src/components/github/can-manage-github";
import { overview } from "../src/stories/fixtures/overview";

const admin = overview().you;

describe("canManageGitHub (GH-10)", () => {
  it("is true for a human admin signed in as themselves", () => {
    expect(canManageGitHub(admin)).toBe(true);
  });
  it("is false for members, agents, persona connections and before the overview loads", () => {
    expect(canManageGitHub({ ...admin, role: "member" })).toBe(false);
    expect(canManageGitHub({ ...admin, kind: "agent" })).toBe(false);
    expect(canManageGitHub({ ...admin, via: "sam-claude" })).toBe(false);
    expect(canManageGitHub(undefined)).toBe(false);
  });
});
