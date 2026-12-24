import type { PrBackfillReportDTO, RepoSyncResultDTO, RepoSyncStatusDTO, SyncReportDTO } from "@scaffold/github-core";
import { ApiError } from "../api/api-error.js";
import type { CommandContext } from "./context.js";

export const GITHUB_SYNC_USAGE = `  scaffold github sync [SPACE]              Sync pull requests from GitHub now (every space's repo, or one
      space's); a repo synced in the last 30 seconds is skipped. The server also syncs on its own every
      SCAFFOLD_GITHUB_SYNC_INTERVAL seconds (default 120).
  scaffold github backfill [SPACE]          Link the pull requests tasks recorded in metadata.pr (admins only;
      every space with a repo, or one space's). Running it again changes nothing, and its links don't move tasks.`;

const at = (t: string | null) => t?.slice(0, 19).replace("T", " ") ?? "never";

const OUTCOME: Record<RepoSyncResultDTO["outcome"], (r: RepoSyncResultDTO) => string> = {
  synced: (r) => `synced, ${r.pull_requests} pull request${r.pull_requests === 1 ? "" : "s"} read, ${r.changed} changed`,
  fresh: (r) => `skipped, synced at ${at(r.last_synced_at)} (less than 30 seconds ago)`,
  busy: () => "skipped, another process is syncing it",
  rate_limited: (r) => `rate limited until ${at(r.rate_limited_until)}`,
  failed: () => "failed",
  stopped: () => "stopped",
};

const NO_REPO = "No space has a GitHub repo; set one with `scaffold github repo set <SPACE> <owner/name>`.";

/** What a sync pass did, one line per repo. */
export function describeSyncReport(report: SyncReportDTO): string {
  if (report.skipped) return `Nothing synced: ${report.skipped.message}${report.skipped.hint ? `\n  ${report.skipped.hint}` : ""}`;
  if (!report.repos.length) return NO_REPO;
  return report.repos.flatMap((r) => [`${r.repo} (${r.spaces.join(", ")}): ${OUTCOME[r.outcome](r)}`, ...(r.error ? [`  ${r.error}`] : [])]).join("\n");
}

/** Each repo's sync state, under `github status`. */
export function describeRepoSync(repos: readonly RepoSyncStatusDTO[] | undefined): string[] {
  if (!repos?.length) return [];
  return [
    "  repos:",
    ...repos.flatMap((r) => [
      `    ${r.repo} (${r.spaces.join(", ")}): last synced ${at(r.last_synced_at)}${r.syncing ? ", syncing now" : ""}${r.rate_limited_until ? `, rate limited until ${at(r.rate_limited_until)}` : ""}`,
      ...(r.last_error ? [`      ${r.last_error}`] : []),
    ]),
  ];
}

const REASON: Record<PrBackfillReportDTO["skipped"][number]["reason"], string> = {
  already_linked: "already linked",
  unlinked: "unlinked by hand",
  other_repo: "another repo",
  not_a_pull_request: "not a pull request URL",
  failed: "failed",
};

/** What the backfill did: the spaces, one line per link made, and the skipped values by reason. */
export function describeBackfillReport(report: PrBackfillReportDTO): string {
  if (!report.spaces.length) return "No non-archived space has a GitHub repo; set one with `scaffold github repo set <SPACE> <owner/name>`.";
  const already = report.skipped.filter((s) => s.reason === "already_linked").length;
  return [
    ...report.spaces.flatMap((s) => [
      `${s.space} (${s.repo}): ${s.tasks_with_pr} task${s.tasks_with_pr === 1 ? "" : "s"} with metadata.pr`,
      ...(s.complete ? [] : ["  it has 5000 tasks or more, the most one query reads: some tasks may not have been backfilled"]),
    ]),
    ...report.linked.map((l) => `linked ${l.pull_request} to ${l.task} (${l.state})`),
    ...report.skipped.map((s) => `skipped ${s.task} ${s.value}: ${REASON[s.reason]}${s.reason === "already_linked" ? "" : ` (${s.detail})`}`),
    `${report.linked.length} linked, ${report.skipped.length} skipped${already ? ` (${already} already linked)` : ""}.`,
    ...(report.stopped ? ["Stopped before every task was tried: the server was shutting down. Run it again to carry on; what is linked is skipped."] : []),
  ].join("\n");
}

/**
 * The backfill is one request that calls GitHub once per PR not linked yet, so a first run over many
 * tasks can outlast the connection (Node's fetch waits 300 s for the answer's headers; a proxy may cut
 * it sooner). The server goes on linking; the backfill is idempotent, so say to run it again.
 */
function unfinished(e: unknown, space: string | undefined): unknown {
  if (!(e instanceof ApiError)) return e;
  const dropped = e.code === "UNREACHABLE" || e.code === "BAD_RESPONSE" || e.status === 502 || e.status === 503 || e.status === 504;
  if (!dropped) return e;
  return new ApiError(
    e.code,
    `The backfill's request ended before the server answered (${e.message}) The server may still be linking pull requests.`,
    `It is safe to run again: what is already linked is skipped. Run \`scaffold github backfill${space ? ` ${space}` : " <SPACE>"}\` again${space ? "" : ", one space at a time if it keeps timing out,"} to finish it and see the report (\`scaffold github status\` checks the server is up).`,
    e.status,
  );
}

/** `scaffold github sync [SPACE]` (`POST /api/github/sync`, which runs the PR automation after it) and `github backfill [SPACE]` (`POST /api/github/backfill`). */
export async function runGitHubSyncCommand(ctx: CommandContext, cmd: "sync" | "backfill", args: string[]): Promise<boolean> {
  if (args.length > 1) return false;
  const [space] = args;
  if (cmd === "sync") {
    const r = await (await ctx.client()).post<SyncReportDTO>("/api/github/sync", { space });
    ctx.print(r, () => describeSyncReport(r));
  } else {
    const client = await ctx.client();
    let r: PrBackfillReportDTO;
    try {
      r = await client.post<PrBackfillReportDTO>("/api/github/backfill", { space });
    } catch (e) {
      throw unfinished(e, space);
    }
    ctx.print(r, () => describeBackfillReport(r));
  }
  return true;
}
