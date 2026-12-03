// DOCS-11 review: the stdio entry point checks Docs' data directory only when it serves Docs, so a
// Tasker-only stdio server on Postgres starts without SCAFFOLD_DATA_DIR, as it did before DOCS-11.
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ScaffoldError } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { stdioStartup } from "../src/mcp-stdio-startup.js";
// The shared test-database helper (in-memory SQLite, or a fresh Postgres schema with SCAFFOLD_TEST_DATABASE_URL).
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const PG = "postgres://scaffold@127.0.0.1:1/never_opened";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe("stdioStartup", () => {
  it("doesn't need a data directory on Postgres when Docs isn't served", () => {
    const { modules, dataDir } = stdioStartup({ SCAFFOLD_DATABASE_URL: PG, SCAFFOLD_MCP_MODULES: "tasker" });
    expect(modules.map((m) => m.name)).toEqual(["tasker"]);
    expect(dataDir).toBeNull();
  });

  it("refuses Docs on Postgres without SCAFFOLD_DATA_DIR, naming the variable", () => {
    expect(() => stdioStartup({ SCAFFOLD_DATABASE_URL: PG })).toThrow(ScaffoldError);
    expect(() => stdioStartup({ SCAFFOLD_DATABASE_URL: PG })).toThrow(/SCAFFOLD_DATA_DIR is not set/);
    expect(stdioStartup({ SCAFFOLD_DATABASE_URL: PG, SCAFFOLD_DATA_DIR: "/srv/scaffold" }).dataDir).toMatch(/scaffold$/);
  });

  it("keeps the SQLite file's directory as Docs' data directory", () => {
    expect(stdioStartup({ SCAFFOLD_DATABASE_URL: "sqlite::memory:" }).dataDir).toBeNull();
    expect(stdioStartup({ SCAFFOLD_DATABASE_URL: "sqlite:/tmp/x/s.db" }).dataDir).toMatch(/x$/);
  });
});

describe("the built stdio entry point", () => {
  // Needs a real Postgres (SCAFFOLD_TEST_DATABASE_URL) and the built dist (npm run build).
  it.skipIf(testDialect !== "postgres")("starts on Postgres without SCAFFOLD_DATA_DIR when SCAFFOLD_MCP_MODULES=tasker", async () => {
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    Object.assign(env, { SCAFFOLD_DATABASE_URL: db.url, SCAFFOLD_MCP_MODULES: "tasker", SCAFFOLD_ACTOR: "stdio-test" });
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../dist/mcp-stdio.js", import.meta.url))], env, stderr: "pipe" }));
    cleanups.push(() => client.close());
    expect(client.getServerVersion()?.name).toBe("scaffold");
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("get_overview");
    expect(tools).not.toContain("list_docs");
    const overview = await client.callTool({ name: "get_overview", arguments: {} });
    expect(overview.isError).toBeFalsy();
  }, 30_000);
});
