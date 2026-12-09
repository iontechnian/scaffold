import { useEffect, useState } from "react";
import { api, type SpaceDTO, type TaskDetail } from "../../api";
import type { PullRequestClient } from "../../api/pull-requests";
import { failureMessage } from "../../api-failure";
import { pullRequestInput, stillListed, unlinkConfirmText } from "../../task-pull-requests/pr-display";
import { syncProblem } from "../../task-pull-requests/sync-problem";
import { Icon } from "../../util";
import { LinkPullRequestForm } from "./LinkPullRequestForm";
import { PullRequestRow } from "./PullRequestRow";

interface Props {
  task: Pick<TaskDetail, "ref" | "space" | "pull_requests">;
  /** The space's repo (SpaceDTO's `github`); the section is hidden without one. */
  github: SpaceDTO["github"];
  /** Rereads the task (the drawer's refresh), after a change and after Refresh's sync. */
  onChanged: () => void;
  onAuthRequired?: () => void;
  /** The requests this section makes; the app's `api` by default, a stub in stories. */
  client?: PullRequestClient;
  /** Asks before unlinking; `window.confirm` by default, a stub in stories and tests. */
  confirm?: (text: string) => boolean;
}

/**
 * The task drawer's Pull requests section (GH-12, docs/suite/github.md §5 and §10): the task's live linked
 * PRs from get_task's `pull_requests`, linking one by hand, unlinking one (an auto-linked PR then stays
 * unlinked across syncs, as the confirm says) and Refresh, which runs sync now for the task's space and then
 * rereads the task (GH-18; a repo synced in the last 30 seconds is skipped, so presses stay cheap; a refused,
 * rate-limited or failed sync is shown in the section). Hidden when the space has no repo. The drawer rereads the task when it opens and on its live refresh, so synced changes show.
 */
export function PullRequests({ task, github, onChanged, onAuthRequired, client = api, confirm = (t) => window.confirm(t) }: Props) {
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // What Refresh's sync gave (refused, rate limited, ...), kept apart from `error` so neither clears the other.
  const [syncNote, setSyncNote] = useState<string | null>(null);
  // A refused link or unlink, shown in the section (the drawer's banner may be scrolled out of view) until the next try.
  const [error, setError] = useState<string | null>(null);
  // PRs unlinked here, hidden until a reread no longer lists them: a reread started before the unlink
  // may still carry one, and showing it again would let its x be pressed twice. Linking one again here
  // shows it at once.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setGone((g) => stillListed(g, task.pull_requests)), [task.pull_requests]);
  if (!github) return null;
  const prs = (task.pull_requests ?? []).filter((p) => !gone.has(p.uri));
  const repos = new Set(prs.map((p) => p.repo));
  const fail = (e: unknown) => {
    setError(failureMessage(e, onAuthRequired));
  };

  const link = async (text: string) => {
    setError(null);
    try {
      const { pull_request } = await client.linkPullRequest(task.ref, pullRequestInput(text));
      setGone((g) => {
        if (!g.has(pull_request.uri)) return g;
        const next = new Set(g);
        next.delete(pull_request.uri);
        return next;
      });
      setLinking(false);
      onChanged();
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  const refresh = async () => {
    setSyncNote(null);
    setSyncing(true);
    let reread = true;
    try {
      setSyncNote(syncProblem(await client.syncPullRequests(task.space)));
    } catch (e) {
      const message = failureMessage(e, onAuthRequired);
      // An expired session asks for sign-in instead; rereading would only fail the same way.
      reread = message !== null;
      setSyncNote(message);
    } finally {
      setSyncing(false);
    }
    if (reread) onChanged();
  };
  const unlink = async (pr: (typeof prs)[number]) => {
    if (!confirm(unlinkConfirmText(pr, task.ref))) return;
    setError(null);
    setBusy(true);
    try {
      await client.unlinkPullRequest(task.ref, pr.uri);
      setGone((g) => new Set(g).add(pr.uri));
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section pull-requests">
      <div className="attachments-head">
        <h3>Pull requests{prs.length ? ` · ${prs.length}` : ""}</h3>
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => void refresh()} disabled={syncing} aria-busy={syncing} title="Sync this space's pull requests from GitHub now">
          <Icon name="refresh" size={13} /> {syncing ? "Syncing…" : "Refresh"}
        </button>
        <button className="btn ghost small" onClick={() => setLinking(true)} disabled={linking}>
          <Icon name="plus" size={13} /> Link PR
        </button>
      </div>
      {linking && (
        <LinkPullRequestForm
          repo={github.repo}
          onLink={link}
          onCancel={() => {
            setLinking(false);
            setError(null);
          }}
        />
      )}
      {syncNote && <div className="banner error pr-error">{syncNote}</div>}
      {error && <div className="banner error pr-error">{error}</div>}
      {prs.length > 0 ? (
        <ul className="pr-list">
          {prs.map((pr) => (
            <PullRequestRow key={pr.uri} pr={pr} showRepo={repos.size > 1} onUnlink={busy ? undefined : () => void unlink(pr)} />
          ))}
        </ul>
      ) : (
        <div className="attachments-empty muted small">
          No pull requests. A PR whose branch, title or description names {task.ref} links itself; link others by hand.
        </div>
      )}
    </section>
  );
}
