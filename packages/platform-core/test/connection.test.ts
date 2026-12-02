import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { legacyEnvNotice, resetLegacyEnvUsage } from "../src/index.js";
import { createDatabase, resolveDatabaseUrl } from "../src/db/connection.js";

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

describe("createDatabase", () => {
  it("closes the SQLite handle when the file can't be opened as a database", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-connection-"));
    const close = vi.spyOn(Database.prototype, "close");
    try {
      const path = join(dir, "not-a-database.db");
      writeFileSync(path, "this is not a SQLite file, and it is long enough to have a header...".repeat(4));
      await expect(createDatabase({ driver: "sqlite", path })).rejects.toMatchObject({ code: "SQLITE_NOTADB" });
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
