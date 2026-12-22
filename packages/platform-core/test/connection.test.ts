import { beforeEach, describe, expect, it } from "vitest";
import { ScaffoldError, describeDatabase, legacyEnvNotice, resetLegacyEnvUsage } from "../src/index.js";
import { resolveDatabaseUrl } from "../src/db/connection.js";

beforeEach(() => resetLegacyEnvUsage());

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  try {
    for (const [k, v] of Object.entries(vars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function refusal(fn: () => unknown): ScaffoldError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ScaffoldError);
    return err as ScaffoldError;
  }
  throw new Error("expected a refusal");
}

describe("resolveDatabaseUrl", () => {
  it("accepts postgres:// and postgresql:// URLs", () => {
    expect(resolveDatabaseUrl("postgres://u:p@h:5432/d")).toEqual({ driver: "postgres", connectionString: "postgres://u:p@h:5432/d" });
    expect(resolveDatabaseUrl(" postgresql://h/d ")).toEqual({ driver: "postgres", connectionString: "postgresql://h/d" });
  });

  it("reads the old TASKER_DATABASE_URL when SCAFFOLD_DATABASE_URL is not set", () => {
    withEnv({ SCAFFOLD_DATABASE_URL: undefined, TASKER_DATABASE_URL: "postgres://h/old" }, () => {
      expect(resolveDatabaseUrl()).toEqual({ driver: "postgres", connectionString: "postgres://h/old" });
      expect(legacyEnvNotice()).toContain("TASKER_DATABASE_URL -> SCAFFOLD_DATABASE_URL");
      process.env.TASKER_DATABASE_URL = "mysql://nope";
      const err = refusal(() => resolveDatabaseUrl());
      expect(err.message).toContain('TASKER_DATABASE_URL "mysql://nope" is not a Postgres URL');
    });
  });

  it("refuses a sqlite: URL, pointing at the importer (decisions.md D86)", () => {
    const err = refusal(() => resolveDatabaseUrl("sqlite:/data/tasker.db"));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain("supports only Postgres");
    expect(err.hint).toContain("scaffold-server import-sqlite <file>");
    withEnv({ SCAFFOLD_DATABASE_URL: "sqlite::memory:" }, () => {
      expect(refusal(() => resolveDatabaseUrl()).message).toContain('SCAFFOLD_DATABASE_URL "sqlite::memory:"');
    });
  });

  it("refuses a missing URL, naming the variable", () => {
    withEnv({ SCAFFOLD_DATABASE_URL: undefined, TASKER_DATABASE_URL: undefined, SCAFFOLD_DEFAULT_DATABASE_URL: undefined }, () => {
      const err = refusal(() => resolveDatabaseUrl());
      expect(err.message).toBe("SCAFFOLD_DATABASE_URL is not set. scaffold needs a Postgres database.");
      expect(err.hint).toContain("postgres://");
    });
  });
});

describe("describeDatabase", () => {
  it("masks the password", () => {
    expect(describeDatabase(resolveDatabaseUrl("postgres://tasker:secret@db:5432/tasker"))).toBe("postgres://tasker:***@db:5432/tasker");
  });
});
