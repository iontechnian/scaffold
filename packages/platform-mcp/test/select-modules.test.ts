// DOCS-11: the module filter (SCAFFOLD_MCP_MODULES) picks which modules one MCP server exposes.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { SCAFFOLD_SERVER_INFO, createMcpServer, selectMcpModules } from "../src/index.js";

const modules = [{ name: "tasker" }, { name: "docs" }, { name: "diagram" }];

function error(run: () => unknown): ScaffoldError {
  try {
    run();
  } catch (e) {
    if (e instanceof ScaffoldError) return e;
    throw e;
  }
  throw new Error("expected a ScaffoldError");
}

describe("selectMcpModules", () => {
  it("serves every module when the filter is unset or blank", () => {
    expect(selectMcpModules(modules, undefined)).toEqual(modules);
    expect(selectMcpModules(modules, " , ")).toEqual(modules);
  });

  it("keeps the given modules in module order, ignoring case and spaces", () => {
    expect(selectMcpModules(modules, "tasker").map((m) => m.name)).toEqual(["tasker"]);
    expect(selectMcpModules(modules, " Diagram , TASKER ").map((m) => m.name)).toEqual(["tasker", "diagram"]);
  });

  it("ignores case in the modules' own names too", () => {
    const mixed = [{ name: "tasker" }, { name: "Docs" }];
    expect(selectMcpModules(mixed, "tasker,DOCS").map((m) => m.name)).toEqual(["tasker", "Docs"]);
    expect(error(() => selectMcpModules(mixed, "tasker,nope")).hint).toContain("Valid modules: tasker, docs.");
  });

  it("refuses an unknown name, naming the valid modules and the setting", () => {
    const err = error(() => selectMcpModules(modules, "tasker,dcos,nope", "SCAFFOLD_MCP_MODULES"));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toBe('SCAFFOLD_MCP_MODULES names unknown modules: "dcos", "nope".');
    expect(err.hint).toContain("Valid modules: tasker, docs, diagram.");
  });

  it("refuses a filter without tasker, whose tools the preamble names", () => {
    const err = error(() => selectMcpModules(modules, "docs", "SCAFFOLD_MCP_MODULES"));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toBe('SCAFFOLD_MCP_MODULES leaves out "tasker".');
    expect(err.hint).toContain('"tasker,docs"');
  });

  it("accepts loaded modules without an MCP part, serving nothing for them, but still requires tasker", () => {
    const served = [{ name: "tasker" }, { name: "docs" }];
    expect(selectMcpModules(served, "tasker,docs, Diagram", "SCAFFOLD_MCP_MODULES", ["diagram"]).map((m) => m.name)).toEqual(["tasker", "docs"]);
    expect(error(() => selectMcpModules(served, "diagram", "SCAFFOLD_MCP_MODULES", ["diagram"])).message).toBe('SCAFFOLD_MCP_MODULES leaves out "tasker".');
    expect(error(() => selectMcpModules(served, "tasker,nope", "SCAFFOLD_MCP_MODULES", ["diagram"])).hint).toContain("Valid modules: tasker, docs (diagram also accepted, with no MCP tools yet).");
  });

  it("refuses a module list that createMcpServer would refuse, even unfiltered", () => {
    expect(error(() => selectMcpModules([{ name: "docs" }], undefined)).code).toBe("VALIDATION");
    expect(error(() => selectMcpModules([{ name: "tasker" }, { name: "tasker" }], "tasker")).code).toBe("CONFLICT");
  });
});

describe("SCAFFOLD_SERVER_INFO", () => {
  it("is the one server name, and createMcpServer's default", async () => {
    expect(SCAFFOLD_SERVER_INFO).toEqual({ name: "scaffold", version: "0.3.0" });
    const handle = { services: {}, actingAs: async () => handle };
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await (await createMcpServer(handle, [{ name: "tasker", instructions: "", tools: [] }])).connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    expect(client.getServerVersion()).toEqual(SCAFFOLD_SERVER_INFO);
    await client.close();
  });
});
