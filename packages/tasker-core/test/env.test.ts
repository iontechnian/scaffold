import { beforeEach, describe, expect, it } from "vitest";
import { legacyEnvNotice, readEnv, resetLegacyEnvUsage } from "../src/shared/env.js";
import { resolveDatabaseUrl } from "../src/db/connection.js";

beforeEach(() => resetLegacyEnvUsage());

describe("readEnv", () => {
  it("prefers SCAFFOLD_ and reports nothing deprecated", () => {
    expect(readEnv("PORT", { SCAFFOLD_PORT: "5000", TASKER_PORT: "4000" })).toBe("5000");
    expect(legacyEnvNotice()).toBeNull();
  });

  it("falls back to TASKER_ and names it in one deprecation line", () => {
    expect(readEnv("PORT", { TASKER_PORT: "4000" })).toBe("4000");
    expect(readEnv("AUTH", { TASKER_AUTH: "token" })).toBe("token");
    expect(readEnv("HOST", {})).toBeUndefined();
    const notice = legacyEnvNotice();
    expect(notice).toContain("TASKER_AUTH -> SCAFFOLD_AUTH, TASKER_PORT -> SCAFFOLD_PORT");
    expect(notice).not.toContain("HOST");
    expect(notice!.split("\n")).toHaveLength(1);
  });

  it("treats an empty SCAFFOLD_ value as set, like the ?? reads it replaced", () => {
    expect(readEnv("USER", { SCAFFOLD_USER: "", TASKER_USER: "old" })).toBe("");
    expect(legacyEnvNotice()).toBeNull();
  });
});

describe("resolveDatabaseUrl", () => {
  it("reads the old TASKER_DATABASE_URL when SCAFFOLD_DATABASE_URL is not set", () => {
    const saved = { s: process.env.SCAFFOLD_DATABASE_URL, t: process.env.TASKER_DATABASE_URL };
    try {
      delete process.env.SCAFFOLD_DATABASE_URL;
      process.env.TASKER_DATABASE_URL = "sqlite::memory:";
      expect(resolveDatabaseUrl()).toEqual({ driver: "sqlite", path: ":memory:" });
      expect(legacyEnvNotice()).toContain("TASKER_DATABASE_URL -> SCAFFOLD_DATABASE_URL");
    } finally {
      for (const [key, value] of [["SCAFFOLD_DATABASE_URL", saved.s], ["TASKER_DATABASE_URL", saved.t]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
