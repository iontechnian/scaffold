#!/usr/bin/env node
// The stdio MCP entry point: one local agent connection talking straight to the database, serving
// every module's tools from one process named `scaffold` (decisions.md D40). `SCAFFOLD_MCP_MODULES`
// narrows what it exposes. stdout carries the MCP protocol, so everything else goes to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ScaffoldError, legacyEnvNotice, readEnv, type ActorKind } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { startupDataDir } from "./data-dir.js";
import { mcpServerInfo, openServer, servedMcpModules } from "./modules.js";

let modules: ReturnType<typeof servedMcpModules>;
try {
  modules = servedMcpModules("stdio");
} catch (err) {
  if (!(err instanceof ScaffoldError)) throw err;
  console.error(`${err.message}\n  ${err.hint}`);
  process.exit(1);
}
const dataDir = startupDataDir();

const actorId = readEnv("ACTOR")?.trim() || "agent";
const actorKind = (readEnv("ACTOR_KIND")?.trim() as ActorKind) || "agent";
const svc = await openServer({ actor: { id: actorId, kind: actorKind, display_name: readEnv("ACTOR_NAME") ?? null } });

const server = createMcpServer(svc, modules, mcpServerInfo);
await server.connect(new StdioServerTransport());
console.error(
  `${mcpServerInfo.name} MCP server ready (actor: ${svc.actor.id}, modules: ${modules.map((m) => m.name).join(", ")}, db: ${svc.location}, files: ${dataDir ?? "in memory"})`,
);
const deprecated = legacyEnvNotice();
if (deprecated) console.error(deprecated);

const shutdown = async () => {
  await svc.close().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
