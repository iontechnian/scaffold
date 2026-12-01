import { beforeEach, describe, expect, it } from "vitest";
import { envName, legacyEnvNotice, readEnv, resetLegacyEnvUsage } from "../src/shared/env.js";
import { resolveDatabaseUrl } from "../src/db/connection.js";

beforeEach(() => resetLegacyEnvUsage());

describe("readEnv", () => {
  it("prefers SCAFFOLD_ and reports nothing deprecated", () => {
    expect(readEnv("PORT", { SCAFFOLD_PORT: "5000" })).toBe("5000");
    expect(readEnv("HOST", { SCAFFOLD_HOST: "::", TASKER_HOST: "::" })).toBe("::");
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
    expect(legacyEnvNotice()).not.toContain("Deprecated");
  });

  it("reads SCAFFOLD_DEFAULT_ last, so either user-set name beats an image default", () => {
    const image = { SCAFFOLD_DEFAULT_AUTH: "token" };
    expect(readEnv("AUTH", image)).toBe("token");
    expect(readEnv("AUTH", { ...image, TASKER_AUTH: "none" })).toBe("none");
    expect(readEnv("AUTH", { ...image, SCAFFOLD_AUTH: "none" })).toBe("none");
    expect(legacyEnvNotice()).toContain("TASKER_AUTH -> SCAFFOLD_AUTH");
  });

  it("warns, without values, when both names are set to different values", () => {
    expect(readEnv("AUTH", { SCAFFOLD_AUTH: "token", TASKER_AUTH: "none" })).toBe("token");
    expect(readEnv("PORT", { SCAFFOLD_PORT: "4317", TASKER_PORT: "4317" })).toBe("4317");
    const notice = legacyEnvNotice()!;
    expect(notice).toContain("Ignored environment variable: TASKER_AUTH (SCAFFOLD_AUTH is used)");
    expect(notice).not.toContain("PORT");
    expect(notice).not.toContain("none");
    expect(notice).not.toContain("Deprecated");
  });
});

describe("envName", () => {
  it("names the variable the value actually came from", () => {
    expect(envName("AUTH", { TASKER_AUTH: "x" })).toBe("TASKER_AUTH");
    expect(envName("AUTH", { SCAFFOLD_AUTH: "x", TASKER_AUTH: "y" })).toBe("SCAFFOLD_AUTH");
    expect(envName("AUTH", { SCAFFOLD_DEFAULT_AUTH: "x" })).toBe("SCAFFOLD_DEFAULT_AUTH");
    expect(envName("AUTH", {})).toBe("SCAFFOLD_AUTH");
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
      process.env.TASKER_DATABASE_URL = "mysql://nope";
      expect(() => resolveDatabaseUrl()).toThrow('Unsupported TASKER_DATABASE_URL "mysql://nope"');
    } finally {
      for (const [key, value] of [["SCAFFOLD_DATABASE_URL", saved.s], ["TASKER_DATABASE_URL", saved.t]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
