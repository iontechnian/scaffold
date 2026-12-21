#!/usr/bin/env node
// The stdio MCP entry point: one local agent connection talking straight to the database, serving
// every module's tools from one process named `scaffold` (decisions.md D40). `SCAFFOLD_MCP_MODULES`
// narrows what it exposes. stdout carries the MCP protocol, so everything else goes to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ScaffoldError, legacyEnvNotice, readEnv, type ActorKind } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { stdioStartup } from "./mcp-stdio-startup.js";
import { mcpServerInfo, openServer } from "./modules.js";
import { checkStartupDatabaseUrl } from "./startup-database.js";

checkStartupDatabaseUrl();
// The served modules, and Docs' data directory when Docs is among them (mcp-stdio-startup.ts).
let startup: ReturnType<typeof stdioStartup>;
try {
  startup = stdioStartup();
} catch (err) {
  if (!(err instanceof ScaffoldError)) throw err;
  console.error(`${err.message}\n  ${err.hint}`);
  process.exit(1);
}
const { modules, dataDir } = startup;

const actorId = readEnv("ACTOR")?.trim() || "agent";
const actorKind = (readEnv("ACTOR_KIND")?.trim() as ActorKind) || "agent";
const svc = await openServer({ actor: { id: actorId, kind: actorKind, display_name: readEnv("ACTOR_NAME") ?? null } });

// Custom prompts are read once here: a prompt added or deleted later shows after a reconnect.
const server = await createMcpServer(svc, modules, mcpServerInfo);
await server.connect(new StdioServerTransport());
console.error(
  `${mcpServerInfo.name} MCP server ready (actor: ${svc.actor.id}, modules: ${modules.map((m) => m.name).join(", ")}, db: ${svc.location}, files: ${dataDir ?? "not served"})`,
);
const deprecated = legacyEnvNotice();
if (deprecated) console.error(deprecated);

const shutdown = async () => {
  await svc.close().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
