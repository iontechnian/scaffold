import { diagramDocKinds, diagramModule } from "@scaffold/diagram-core";
import { diagramMcp } from "@scaffold/diagram-mcp";
import { AttachmentDetail, AttachmentSummary, DocsAssetPort, DocsContentPort, docsModule } from "@scaffold/docs-core";
import { docsMcp, docsMcpStdio } from "@scaffold/docs-mcp";
import { GITHUB_PROCESS_SETTINGS, PullRequestDetail, PullRequestSummary, RelistOnUnarchive, SpaceRepoPart, githubModule } from "@scaffold/github-core";
import { githubMcp } from "@scaffold/github-mcp";
import { Scaffold, envName, readEnv, systemClock, withNeeds, type ComposedServices, type ScaffoldOpenOptions } from "@scaffold/platform-core";
import { SCAFFOLD_SERVER_INFO, selectMcpModules } from "@scaffold/platform-mcp";
import { RUNNER_PROCESS_SETTINGS, runnerModule } from "@scaffold/runner-core";
import { runnerMcp } from "@scaffold/runner-mcp";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { taskerMcp } from "@scaffold/tasker-mcp";

/**
 * The server's composition (docs/suite/platform.md §3 and §8): every module the server loads, one
 * line each, as its core module (with its needs supplied by `withNeeds(module, needs)` when it has
 * any), its MCP module, and, when it has stdio-only tools, the MCP module the stdio entry point
 * serves instead (`mcpStdio`: Docs' adds `upload_file`, which reads the agent's own disk). This is
 * the only place that knows every module, so cross-module ports are wired here. Adding a module is
 * one line here plus one line in `routes/index.ts`. A module without agent tools may leave out its
 * `mcp` part (every module has one today).
 *
 * Cross-module ports (decisions.md D38): Docs' attachment enrichers go into Tasker's needs (get_task's
 * `attachments`, summaries' `attachment_count`), and Tasker's `TaskerSubjectActivity` into Docs' needs
 * (attach and detach entries in the task's or list's history, D61). Each side matches the other's interface
 * structurally, so this is where the compiler checks that they fit. Diagram's doc kind goes into
 * Docs' needs (`kinds`), which also checks its `#node=` links, so docs-core never imports
 * diagram-core (decisions.md D51), and Docs' `DocsContentPort` into Diagram's (`docs`: diagrams' content
 * is read and written through it, D53). GitHub takes Tasker's `TaskerSubjectActivity` as Docs does (pull
 * request entries in the linked task's history, decisions.md D62), its `SpaceRepoPart` goes into Tasker's
 * `spaceParts` (a space's repo as SpaceDTO's `github`, D64) and its `PullRequestDetail`/`PullRequestSummary` into
 * Tasker's enrichers (get_task's `pull_requests`, summaries' `pr_summary`, D65), and its two PR automation
 * settings into Tasker's `processSettings` (D67), followed by the runner module's `runner_merges_prs` (D75);
 * the runner module takes Tasker's `TaskerSubjectActivity` too (run entries in the task's history, D78) and reads
 * tasks through Tasker's services at call time (D74). Docs' `DocsAssetPort` is Tasker's
 * `AssetPort` (evidence checks and shows its screenshots and logs through it); it judges expired
 * uploads by `systemClock`, the clock `Scaffold.open` gives every root.
 *
 * Order matters: modules are migrated and their MCP tools listed in this order. Tasker comes first
 * and is always loaded (decisions.md D23).
 */
export const serverModules = [
  {
    core: withNeeds(taskerModule, {
      detailEnrichers: [new AttachmentDetail(), new PullRequestDetail()],
      summaryEnrichers: [new AttachmentSummary(), new PullRequestSummary()],
      assets: new DocsAssetPort(systemClock),
      spaceParts: [new SpaceRepoPart()],
      processSettings: [...GITHUB_PROCESS_SETTINGS, ...RUNNER_PROCESS_SETTINGS],
      spaceUnarchiveHooks: [new RelistOnUnarchive()],
    }),
    mcp: taskerMcp,
  },
  { core: withNeeds(docsModule, { subjectActivity: new TaskerSubjectActivity(), kinds: diagramDocKinds }), mcp: docsMcp, mcpStdio: docsMcpStdio },
  { core: withNeeds(diagramModule, { docs: new DocsContentPort() }), mcp: diagramMcp },
  { core: withNeeds(githubModule, { subjectActivity: new TaskerSubjectActivity() }), mcp: githubMcp },
  { core: withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() }), mcp: runnerMcp },
] as const;

type ServerModules = typeof serverModules;
// Generic, so the mapped type over the tuple stays a tuple (with a concrete tuple, `keyof` would
// also map its methods, and `coreModules.map` would be `never`).
type CoresOf<T extends readonly unknown[]> = { readonly [K in keyof T]: T[K] extends { core: infer C } ? C : never };
type CoreModules = CoresOf<ServerModules>;
type ServerModule = ServerModules[number];
/** A module with agent tools (every module today; a module may leave its `mcp` part out). */
const hasMcp = (m: ServerModule): m is Extract<ServerModule, { mcp: unknown }> => "mcp" in m;

/** Every loaded module's core part, in load order: what `Scaffold.open` takes. */
export const coreModules = serverModules.map((m) => m.core) as unknown as CoreModules;
/** Every loaded module's MCP part, in client order: what `/mcp`'s `createMcpServer` takes, unfiltered. */
export const mcpModules = serverModules.filter(hasMcp).map((m) => m.mcp);
/** The same for the stdio entry point: each module's stdio variant where it has one. */
export const stdioMcpModules = serverModules.filter(hasMcp).map((m) => ("mcpStdio" in m ? m.mcpStdio : m.mcp));
/** Loaded modules with no MCP part: `SCAFFOLD_MCP_MODULES` may name them, and they serve nothing. */
// Widened, so the filter still types when every module has an MCP part (as now).
const toollessModules = (serverModules as readonly { core: { name: string }; mcp?: unknown }[]).filter((m) => !("mcp" in m)).map((m) => m.core.name);

/**
 * The MCP modules one transport serves, after the optional `SCAFFOLD_MCP_MODULES` filter
 * (comma-separated module names; unset serves every module). Every module stays loaded in
 * `Scaffold` either way (links, activity and attachments need them); only the MCP surface is
 * filtered. A loaded module without an MCP part (none today) may be named and serves
 * nothing, so a list of every module the server reports still starts. Throws a `ScaffoldError` for
 * an unknown name or a filter without `tasker`, so the entry points call it once at startup
 * (decisions.md D40).
 */
export function servedMcpModules(transport: "http" | "stdio", env: NodeJS.ProcessEnv = process.env) {
  return selectMcpModules(transport === "stdio" ? stdioMcpModules : mcpModules, readEnv("MCP_MODULES", env), envName("MCP_MODULES", env), toollessModules);
}

/** The name and version MCP clients see, on stdio and /mcp alike: `scaffold` (decisions.md D40). */
export const mcpServerInfo = SCAFFOLD_SERVER_INFO;

/** `svc.services` on the server: the platform's services plus every loaded module's. */
export type ServerServices = ComposedServices<CoreModules>;
/** A scope of the server's opened database: the base handle, or one request's caller. */
export type ServerScaffold = Scaffold<ServerServices>;

/** Opens the database with every module. The HTTP server and the admin CLI both start here. */
export function openServer(opts: Omit<ScaffoldOpenOptions<CoreModules>, "modules">): Promise<ServerScaffold> {
  return Scaffold.open({ ...opts, modules: coreModules });
}
