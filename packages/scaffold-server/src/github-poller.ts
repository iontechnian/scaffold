// The GitHub sync loop (GH-7, docs/suite/github.md §6, decisions.md D66): started by the HTTP server
// (index.ts) and stopped on shutdown. The stdio MCP server, the admin CLI and tests never start it.
import { ScaffoldError, envName, readEnv } from "@scaffold/platform-core";
import { settlePrAutomation, type AutomationHandle, type AutomationHostServices, type Services, type SyncReportDTO } from "@scaffold/github-core";

/** The default pause between passes, in seconds. */
export const DEFAULT_SYNC_INTERVAL = 120;
/** The longest pause, a day: well inside what a timer can wait (about 24.8 days, beyond which Node fires at once). */
export const MAX_SYNC_INTERVAL = 86_400;

/** `SCAFFOLD_GITHUB_SYNC_INTERVAL` in seconds (default 120; `0` turns polling off). Anything else is a startup error. */
export function githubSyncInterval(env: NodeJS.ProcessEnv = process.env): number {
  const raw = readEnv("GITHUB_SYNC_INTERVAL", env)?.trim();
  if (!raw) return DEFAULT_SYNC_INTERVAL;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || n > MAX_SYNC_INTERVAL) {
    throw new ScaffoldError("VALIDATION", `Invalid ${envName("GITHUB_SYNC_INTERVAL", env)} "${raw}".`, `Give the seconds between GitHub syncs as a whole number up to ${MAX_SYNC_INTERVAL} (default ${DEFAULT_SYNC_INTERVAL}), or 0 to turn polling off.`);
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
 * limited. After each pass the PR automation runs with the same handle, so its moves record the
 * server's actor as `via` (GH-8, github.md §7).
 */
export function startGitHubPoller<S extends AutomationHostServices & Pick<Services, "pullRequestSync">>(svc: AutomationHandle<S>, intervalSeconds: number, log: Log = console): GitHubPoller {
  const stopping = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let lastSkipped: string | null = null;
  let lastAutomationWarning: string | null = null;
  /** Each repo's last logged problem, so a repo waiting out a rate limit isn't logged every pass. */
  const lastProblem = new Map<string, string>();

  const report = (r: SyncReportDTO) => {
    const skipped = r.skipped?.message ?? null;
    if (skipped !== lastSkipped && skipped) log.log(`GitHub sync: nothing synced: ${skipped}`);
    lastSkipped = skipped;
    for (const repo of r.repos) {
      const problem = repo.outcome === "failed" || repo.outcome === "rate_limited" ? `GitHub sync: ${repo.repo} ${repo.outcome.replace("_", " ")}: ${repo.error ?? ""}`.trimEnd() : null;
      if (problem && problem !== lastProblem.get(repo.repo)) log.warn(problem);
      if (problem) lastProblem.set(repo.repo, problem);
      else if (repo.outcome === "synced") lastProblem.delete(repo.repo);
    }
  };

  const pass = async () => {
    try {
      // A repo synced within half the interval is skipped: with two server replicas, the second one's
      // timer doesn't sync again what the first just did (decisions.md D66 (4)).
      report(await svc.services.pullRequestSync.syncAll({ signal: stopping.signal, freshMs: (intervalSeconds * 1000) / 2 }));
    } catch (err) {
      log.warn(`GitHub sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    // After every pass, even a failed one: links a crashed or skipped run left pending are handled too.
    // A failure that persists is logged once until it changes or a run succeeds, like a repo's problem.
    if (!stopping.signal.aborted) {
      let warned: string | null = null;
      await settlePrAutomation(svc, (m) => (warned = m));
      if (warned && warned !== lastAutomationWarning) log.warn(warned);
      lastAutomationWarning = warned;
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
