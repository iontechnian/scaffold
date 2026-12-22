#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "@scaffold/platform-mcp";
import { Hono, type Context } from "hono";
import { ZodError } from "zod";
import { ScaffoldError, envName, legacyEnvNotice, readEnv } from "@scaffold/platform-core";
import { createAuthenticate } from "./auth.js";
import { loadContentUrlKey } from "./content-url-key.js";
import { ContentUrlSigner } from "./content-url-signer.js";
import { startupDataDir } from "./data-dir.js";
import { checkStartupDatabaseUrl } from "./startup-database.js";
import { trustedProxies } from "./client-address.js";
import { ERROR_STATUS } from "./error-status.js";
import { githubSyncInterval, startGitHubPoller } from "./github-poller.js";
import { syncPasses } from "./github-sync-passes.js";
import type { Env } from "./env.js";
import { mcpServerInfo, openServer, servedMcpModules, type ServerScaffold } from "./modules.js";
import { registerApiRoutes } from "./routes/index.js";
import { signContentUrls } from "./sign-content-urls.js";
import { validationError } from "./validation-error.js";

// Host commands (`scaffold server init | migrate | reset-admin | import-sqlite`, decisions.md D89 (3)) run
// and exit instead of starting the server; `start`, or no command, starts it.
const command = process.argv[2];
if (command !== undefined && command !== "start") {
  const { runHostCommand } = await import("./host/host-command.js");
  const { processHostIo } = await import("./host/host-io.js");
  process.exit(await runHostCommand(process.argv.slice(2), processHostIo()));
}

const here = dirname(fileURLToPath(import.meta.url));
const WEB_DIST = resolve(readEnv("WEB_DIST") ?? join(here, "..", "..", "scaffold-web", "dist"));
const PORT = Number(readEnv("PORT") ?? 4317);
const HOST = readEnv("HOST") ?? "127.0.0.1";

const LOOPBACK = ["127.0.0.1", "localhost", "::1"].includes(HOST);
/**
 * token: every request needs `Authorization: Bearer <token>` (issue them with scaffold-admin).
 * none:  single-user mode; everyone acts as SCAFFOLD_USER. Default only when bound to loopback.
 */
const AUTH = (readEnv("AUTH") ?? (LOOPBACK ? "none" : "token")).toLowerCase();
// The sign-in throttle's trusted proxies (PLAT-25), parsed now so an invalid entry stops startup.
trustedProxies();
if (AUTH !== "none" && AUTH !== "token") {
  console.error(`Invalid ${envName("AUTH")} "${AUTH}". Use "token" or "none".`);
  process.exit(1);
}

checkStartupDatabaseUrl();
const DATA_DIR = startupDataDir();
// Signs asset content URLs for the web app (decisions.md D41); the key lives in the data dir.
let contentUrls: ContentUrlSigner;
try {
  contentUrls = new ContentUrlSigner(loadContentUrlKey(DATA_DIR));
} catch (err) {
  if (!(err instanceof ScaffoldError)) throw err;
  console.error(`${err.message}\n  ${err.hint}`);
  process.exit(1);
}

// Seconds between GitHub syncs (SCAFFOLD_GITHUB_SYNC_INTERVAL; 0 turns polling off), checked once here.
let SYNC_INTERVAL: number;
try {
  SYNC_INTERVAL = githubSyncInterval();
} catch (err) {
  if (!(err instanceof ScaffoldError)) throw err;
  console.error(`${err.message}\n  ${err.hint}`);
  process.exit(1);
}

// Which modules /mcp exposes (SCAFFOLD_MCP_MODULES; every module when unset), checked once here.
let MCP_MODULES: ReturnType<typeof servedMcpModules>;
try {
  MCP_MODULES = servedMcpModules();
} catch (err) {
  if (!(err instanceof ScaffoldError)) throw err;
  console.error(`${err.message}\n  ${err.hint}`);
  process.exit(1);
}

const userId = (readEnv("USER") ?? userInfo().username).toLowerCase().replace(/[^a-z0-9._@-]+/g, "-");
// In token mode this base handle only authenticates; every request runs as the token's actor.
const svc = await openServer({ actor: { id: AUTH === "none" ? userId : "server", kind: "human" }, register: AUTH === "none" });

const app = new Hono<Env>();

app.onError((err, c) => {
  if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
  if (err instanceof ZodError) return c.json(validationError(err), 400);
  console.error(err);
  return c.json({ error: "INTERNAL", message: err.message }, 500);
});

app.get("/healthz", (c) => c.json({ ok: true, auth: AUTH }));

// Bearer tokens (or none), with two narrow exceptions: the token-less PUT to a one-time upload URL
// (`PUT /api/uploads/upl_...?t=<secret>`, docs/suite/docs.md §4) and the GET of an asset's content
// with a signed `?t=` (decisions.md D41); see auth.ts.
const authenticate = createAuthenticate(svc, AUTH, contentUrls);
app.use("/api/*", authenticate);
app.use("/api/*", signContentUrls(contentUrls));
app.use("/mcp", authenticate);

// MCP over Streamable HTTP, the one way agents reach scaffold (decisions.md D88). Stateless: one server
// per request, carrying every served module's tools (modules.ts) and bound to the caller's identity
// (the token says who the agent is; `actor` picks a persona, `via` records the token). Custom prompts are read when the server is built, so a new
// one shows on the next request.
app.all("/mcp", async (c) => {
  const server = await createMcpServer(c.get("svc"), MCP_MODULES, mcpServerInfo);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});

// REST API for the web UI: each module's route group under routes/.
registerApiRoutes(app);

// --- Static web UI (single-page app) ---------------------------------------
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

async function sendFile(c: Context<Env>, path: string) {
  const data = await readFile(path);
  return c.body(data, 200, { "content-type": MIME[extname(path)] ?? "application/octet-stream" });
}

app.get("*", async (c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "NOT_FOUND", message: "Unknown API route." }, 404);
  const target = normalize(join(WEB_DIST, decodeURIComponent(c.req.path)));
  if (target.startsWith(WEB_DIST + sep)) {
    const info = await stat(target).catch(() => null);
    if (info?.isFile()) return sendFile(c, target);
  }
  const index = join(WEB_DIST, "index.html");
  if (await stat(index).catch(() => null)) return sendFile(c, index);
  return c.text("Web UI not built yet. Run: npm run build", 503);
});

const tokens = AUTH === "token" ? await svc.services.tokens.countTokens() : 0;
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  const base = `http://${HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST}:${info.port}`;
  console.log(`scaffold web UI: ${base}   MCP endpoint: ${base}/mcp (${MCP_MODULES.map((m) => m.name).join(", ")})`);
  console.log(`  auth: ${AUTH}${AUTH === "none" ? ` (acting as ${svc.actor.id})` : ` (${tokens} active token${tokens === 1 ? "" : "s"})`}   database: ${svc.location}   files: ${DATA_DIR}`);
  if (AUTH === "none" && !LOOPBACK) console.warn("  WARNING: auth is disabled on a non-loopback address; anyone who can reach this port has full access.");
  if (AUTH === "token" && tokens === 0) console.log("  No access tokens yet. Set up the first admin with: scaffold server init --admin <username>");
  // Signing in checks the browser's Origin (csrf.ts); behind a proxy that rewrites Host it only matches the configured public URL.
  if (AUTH === "token" && !readEnv("TRUSTED_PROXIES")?.trim()) console.log(`  Behind a reverse proxy or Docker's port forwarding, set ${envName("TRUSTED_PROXIES")} to the proxy's address, or failed sign-ins are throttled per username only, not per client address.`);
  if (AUTH === "token" && !readEnv("PUBLIC_URL")?.trim()) console.log(`  Behind a reverse proxy, set ${envName("PUBLIC_URL")} to the address people open, or web sign-in is refused as cross-origin.`);
  const deprecated = legacyEnvNotice();
  if (deprecated) for (const line of deprecated.split("\n")) console.warn(`  ${line}`);
});

// Keeps linked pull requests current (docs/suite/github.md §6); without a connection each pass does nothing.
const poller = startGitHubPoller(svc, SYNC_INTERVAL);

const shutdown = () => {
  server.close();
  // Stop GitHub sync passes (the poller's and any sync now) and let them release their leases first.
  Promise.all([poller.stop(), syncPasses.stop()])
    .then(() => svc.close())
    .finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
