import { docsModule } from "@scaffold/docs-core";
import { docsMcp } from "@scaffold/docs-mcp";
import { Scaffold, type ComposedServices, type ScaffoldOpenOptions } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { TASKER_SERVER_INFO, taskerMcp } from "@scaffold/tasker-mcp";

/**
 * The server's composition (docs/suite/platform.md §3 and §8): every module the server loads, one
 * line each, as its core module (with its needs supplied by `withNeeds(module, needs)` when it has
 * any) and its MCP module. This is the only place that knows every module, so cross-module ports
 * are wired here. Adding a module is one line here plus one line in `routes/index.ts`.
 *
 * Order matters: modules are migrated and their MCP tools listed in this order. Tasker comes first
 * and is always loaded (decisions.md D23).
 */
export const serverModules = [
  { core: taskerModule, mcp: taskerMcp },
  { core: docsModule, mcp: docsMcp },
] as const;

type ServerModules = typeof serverModules;
// Generic, so the mapped type over the tuple stays a tuple (with a concrete tuple, `keyof` would
// also map its methods, and `coreModules.map` would be `never`).
type CoresOf<T extends readonly unknown[]> = { readonly [K in keyof T]: T[K] extends { core: infer C } ? C : never };
type CoreModules = CoresOf<ServerModules>;

/** Every loaded module's core part, in load order: what `Scaffold.open` takes. */
export const coreModules = serverModules.map((m) => m.core) as unknown as CoreModules;
/** Every loaded module's MCP part, in client order: what `/mcp`'s `createMcpServer` takes. */
export const mcpModules = serverModules.map((m) => m.mcp);

/**
 * The name and version MCP clients see at /mcp: tasker-mcp's, kept from before the server composed
 * modules, when /mcp served tasker-mcp's `scaffold-tasker` server, so clients see no change (decisions.md D30).
 */
export const mcpServerInfo = TASKER_SERVER_INFO;

/** `svc.services` on the server: the platform's services plus every loaded module's. */
export type ServerServices = ComposedServices<CoreModules>;
/** A scope of the server's opened database: the base handle, or one request's caller. */
export type ServerScaffold = Scaffold<ServerServices>;

/** Opens the database with every module. The HTTP server and the admin CLI both start here. */
export function openServer(opts: Omit<ScaffoldOpenOptions<CoreModules>, "modules">): Promise<ServerScaffold> {
  return Scaffold.open({ ...opts, modules: coreModules });
}
