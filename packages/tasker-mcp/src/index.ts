#!/usr/bin/env node
// stdio entry point: one local agent connection talking straight to the database.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TaskerService, legacyEnvNotice, readEnv, type ActorKind } from "@scaffold/tasker-core";
import { createMcpServer } from "./server.js";

const actorId = readEnv("ACTOR")?.trim() || "agent";
const actorKind = (readEnv("ACTOR_KIND")?.trim() as ActorKind) || "agent";

const svc = await TaskerService.open({
  actor: { id: actorId, kind: actorKind, display_name: readEnv("ACTOR_NAME") ?? null },
});

const server = createMcpServer(svc);
await server.connect(new StdioServerTransport());
console.error(`scaffold-tasker MCP server ready (actor: ${svc.actor.id}, db: ${svc.location})`);
const deprecated = legacyEnvNotice();
// stderr: stdout carries the MCP protocol.
if (deprecated) console.error(deprecated);

const shutdown = async () => {
  await svc.close().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
