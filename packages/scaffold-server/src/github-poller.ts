// The GitHub sync loop (GH-7, docs/suite/github.md §6, decisions.md D66): started by the HTTP server
// (index.ts) and stopped on shutdown. The stdio MCP server, the admin CLI and tests never start it.
import { ScaffoldError, envName, readEnv } from "@scaffold/platform-core";
import type { Services, SyncReportDTO } from "@scaffold/github-core";

/** The default pause between passes, in seconds. */
export const DEFAULT_SYNC_INTERVAL = 120;

/** `SCAFFOLD_GITHUB_SYNC_INTERVAL` in seconds (default 120; `0` turns polling off). Anything else is a startup error. */
export function githubSyncInterval(env: NodeJS.ProcessEnv = process.env): number {
  const raw = readEnv("GITHUB_SYNC_INTERVAL", env)?.trim();
  if (!raw) return DEFAULT_SYNC_INTERVAL;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n)) {
    throw new ScaffoldError("VALIDATION", `Invalid ${envName("GITHUB_SYNC_INTERVAL", env)} "${raw}".`, `Give the seconds between GitHub syncs as a whole number (default ${DEFAULT_SYNC_INTERVAL}), or 0 to turn polling off.`);
  }
  return n;
}

export interface GitHubPoller {
  /** Stops the loop: aborts a running pass between pages (its cursor stays) and waits for it to end. */
  stop(): Promise<void>;
}

type Log = Pick<Console, "log" | "warn">;

/**
 * Runs `pullRequestSync.syncAll()` on the server's base handle, then waits `intervalSeconds` and
 * runs it again, until stopped; the first pass starts at once. Passes never overlap. A pass that
 * throws is logged and the loop goes on. It logs only what changes: why nothing is synced (not
 * connected, a locked token), once until that changes, and each repo that failed or was rate
 * limited. GH-8 runs the status automation after each pass here, with the same handle.
 */
export function startGitHubPoller(svc: { services: Pick<Services, "pullRequestSync"> }, intervalSeconds: number, log: Log = console): GitHubPoller {
  const stopping = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let lastSkipped: string | null = null;

  const report = (r: SyncReportDTO) => {
    const skipped = r.skipped?.message ?? null;
    if (skipped !== lastSkipped && skipped) log.log(`GitHub sync: nothing synced: ${skipped}`);
    lastSkipped = skipped;
    for (const repo of r.repos) {
      if (repo.outcome === "failed" || repo.outcome === "rate_limited") log.warn(`GitHub sync: ${repo.repo} ${repo.outcome.replace("_", " ")}: ${repo.error ?? ""}`.trimEnd());
    }
  };

  const pass = async () => {
    try {
      report(await svc.services.pullRequestSync.syncAll({ signal: stopping.signal }));
    } catch (err) {
      log.warn(`GitHub sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!stopping.signal.aborted) timer = setTimeout(tick, intervalSeconds * 1000);
  };
  const tick = () => {
    running = pass();
  };

  if (intervalSeconds > 0) tick();
  return {
    async stop() {
      stopping.abort();
      clearTimeout(timer);
      await running;
    },
  };
}
