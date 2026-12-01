import { beforeEach, describe, expect, it } from "vitest";
import { legacyEnvNotice, resetLegacyEnvUsage } from "@scaffold/platform-core";
import { resolveDatabaseUrl } from "../src/db/connection.js";

beforeEach(() => resetLegacyEnvUsage());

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
