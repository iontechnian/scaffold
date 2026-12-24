// PLAT-14 (decisions.md D86): the built entry points refuse a SQLite (or missing) database URL at
// startup with the message and its hint, which names the importer, not a stack trace.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function start(entry: string, url: string | undefined) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
  if (url !== undefined) env.SCAFFOLD_DATABASE_URL = url;
  env.SCAFFOLD_PORT = "0";
  return spawnSync(process.execPath, [fileURLToPath(new URL(`../dist/${entry}`, import.meta.url))], { env, encoding: "utf8", input: "", timeout: 20_000 });
}

describe("the built entry points", () => {
  // Needs the built dist (npm run build). admin.js is an alias of the scaffold CLI now (PLAT-21) and
  // opens no database.
  for (const entry of ["index.js"]) {
    it(`${entry} stops on a sqlite: URL, naming scaffold-server import-sqlite`, () => {
      const r = start(entry, "sqlite:/tmp/old/tasker.db");
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('SCAFFOLD_DATABASE_URL "sqlite:/tmp/old/tasker.db" is a SQLite database');
      expect(r.stderr).toContain("scaffold-server import-sqlite <file>");
      expect(r.stderr).not.toMatch(/\n\s+at /); // no stack trace
    });
  }

  it("index.js stops without a database URL, naming the variable", () => {
    const r = start("index.js", undefined);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SCAFFOLD_DATABASE_URL is not set");
  });
});
