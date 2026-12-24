// PLAT-21: the startup lines that tell an instance from before (the old `none` mode, TASKER_ names)
// what changed and what to do.
import { describe, expect, it } from "vitest";
import { startupNotices } from "../src/startup-notices.js";

describe("startupNotices", () => {
  it("says nothing for a set-up instance with current settings", () => {
    expect(startupNotices(1, { SCAFFOLD_PORT: "4317" })).toEqual([]);
  });

  it("points at scaffold server init when there are no users, tokens or not", () => {
    expect(startupNotices(0, {})).toEqual(["No users yet, so nobody can sign in. Set up the first admin with: scaffold server init --admin <username>"]);
  });

  it("says the auth modes are gone when SCAFFOLD_AUTH or SCAFFOLD_USER is still set", () => {
    expect(startupNotices(1, { SCAFFOLD_AUTH: "none" })[0]).toMatch(/^SCAFFOLD_AUTH is no longer read: every request needs a token or a signed-in session/);
    expect(startupNotices(1, { SCAFFOLD_AUTH: "token", SCAFFOLD_USER: "elly" })[0]).toMatch(/^SCAFFOLD_AUTH and SCAFFOLD_USER are no longer read/);
  });

  it("names old TASKER_ variables, never their values", () => {
    const [line] = startupNotices(1, { TASKER_PORT: "4000", TASKER_DATABASE_URL: "postgres://u:secret@h/d" });
    expect(line).toBe("Ignored environment variables: TASKER_DATABASE_URL, TASKER_PORT. The old TASKER_ names are no longer read; rename each to its SCAFFOLD_ name.");
    expect(startupNotices(1, { TASKER_PORT: "4000" })[0]).toContain("rename it to SCAFFOLD_PORT.");
  });
});
