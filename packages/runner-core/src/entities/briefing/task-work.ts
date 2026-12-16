import type { BriefingPullRequestDTO, BriefingRunDTO } from "./briefing.dto.js";
import type { BriefingRunRow } from "./briefing-runs.repository.js";
import type { BriefingTaskSource } from "./briefing-services.port.js";

/** What a run's status says about its PR's state. */
const RUN_PR_STATE: Record<string, BriefingPullRequestDTO["state"]> = { active: "open", waiting: "open", merged: "merged", closed: "closed" };

/** At most this many of a task's files are read. */
const MAX_FILES = 200;

/**
 * The files a task touched, from its `metadata.files` (docs/task-workflow.md step 4 records the PR's
 * files there at hand-over): strings only, trimmed, without a leading `./`, each once. Pure.
 */
export function taskFiles(task: Pick<BriefingTaskSource, "metadata">): string[] {
  const raw = task.metadata?.files;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out = new Set<string>();
  for (const f of list) {
    if (typeof f !== "string") continue;
    const p = f.trim().replace(/^\.\//, "");
    if (p) out.add(p);
    if (out.size >= MAX_FILES) break;
  }
  return [...out];
}

/**
 * A task's pull requests, each once by URL: GitHub's links first (with their state), then its runs'
 * PRs (open while the run is open, merged or closed when it ended so, unknown otherwise) and its
 * `metadata.pr` (a URL or a list of them), whose state isn't known here. Pure.
 */
export function taskPullRequests(task: Pick<BriefingTaskSource, "metadata" | "pull_requests">, runs: readonly BriefingRunRow[]): BriefingPullRequestDTO[] {
  const out = new Map<string, BriefingPullRequestDTO>();
  for (const pr of task.pull_requests ?? []) out.set(pr.url, { url: pr.url, state: pr.state, title: pr.title });
  const add = (url: unknown, state: BriefingPullRequestDTO["state"] = null) => {
    if (typeof url === "string" && /^https?:\/\//.test(url.trim()) && !out.has(url.trim())) out.set(url.trim(), { url: url.trim(), state, title: null });
  };
  // A run's latest attempt says most about its PR, so runs are read newest first.
  for (const r of [...runs].reverse()) add(r.pr, RUN_PR_STATE[r.status] ?? null);
  const meta = task.metadata?.pr;
  for (const url of Array.isArray(meta) ? meta : [meta]) add(url);
  return [...out.values()];
}

export const runDTO = (r: BriefingRunRow): BriefingRunDTO => ({ id: r.id, attempt: r.attempt, status: r.status, pr: r.pr });
