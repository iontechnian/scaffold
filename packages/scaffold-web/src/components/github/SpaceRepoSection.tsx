import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import type { SpaceRepoClient, SpaceRepoDTO } from "../../api/space-repos";
import { failureMessage } from "../../api-failure";
import { defaultFilters } from "../../filters";
import { routeHash } from "../../route";
import { SpaceRepoCard } from "./SpaceRepoCard";
import { SpaceRepoForm } from "./SpaceRepoForm";

interface Props {
  spaceKey: string;
  /** Bumped when anything changes; reloads the repo and the connection. */
  tick: number;
  /** Whether the caller is an admin (get_overview's `you.role`): only admins set or clear the repo. */
  admin: boolean;
  /** Whether the caller may open the GitHub connection screen (`canManageGitHub`): only then the not-connected note links to it. */
  canConnect: boolean;
  /** Called after a change so the overview picks up the space's `github`. */
  onChanged: () => void;
  onAuthRequired: () => void;
  /** The requests this section makes; the app's `api` by default, a stub in stories. */
  client?: SpaceRepoClient;
}

const CONNECTION_SETTINGS = routeHash({ view: "github", mode: "board", filters: defaultFilters() });

/**
 * Space settings' GitHub section (GH-11, docs/suite/github.md §4 and §10): the repository the space works
 * against, linked on GitHub; admins set it (checked with GitHub, its refusals shown with their hints), change
 * or clear it; members see it read-only. Says so when the instance isn't connected to GitHub.
 */
export function SpaceRepoSection({ spaceKey, tick, admin, canConnect, onChanged, onAuthRequired, client = api }: Props) {
  const [repo, setRepo] = useState<SpaceRepoDTO | null>(null);
  // null until read, or when the read failed: then no note is shown rather than a wrong one.
  const [connected, setConnected] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  // A failed load's message is cleared by the next good load; a refused change's stays until dismissed.
  const [error, setError] = useState<{ text: string; from: "load" | "change" } | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped by Retry when the first read failed, to read again.
  const [retry, setRetry] = useState(0);
  const authRequired = useRef(onAuthRequired);
  authRequired.current = onAuthRequired;
  const fail = (e: unknown, from: "load" | "change") => {
    const text = failureMessage(e, () => authRequired.current());
    setError(text === null ? null : { text, from });
  };

  // Only the latest read's answer is kept, so a slow read can't overwrite what a change just returned.
  // The connection has its own counter: a change doesn't touch it, so it never drops its read.
  const latest = useRef(0);
  const latestConnection = useRef(0);
  useEffect(() => {
    const n = ++latest.current;
    const c = ++latestConnection.current;
    void client.spaceRepo(spaceKey).then(
      (r) => {
        if (n !== latest.current) return;
        setRepo(r);
        setError((was) => (was?.from === "load" ? null : was));
      },
      (e) => n === latest.current && fail(e, "load"),
    );
    void client.githubConnection().then((r) => c === latestConnection.current && setConnected(r.connected), () => c === latestConnection.current && setConnected(null));
  }, [spaceKey, tick, client, retry]);

  /** Runs one change and shows what it returned; true when it worked. */
  const run = async (fn: () => Promise<SpaceRepoDTO>) => {
    latest.current++;
    setBusy(true);
    setError(null);
    try {
      setRepo(await fn());
      latest.current++;
      setEditing(false);
      onChanged();
      return true;
    } catch (e) {
      fail(e, "change");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = (name: string) => run(() => client.setSpaceRepo(spaceKey, name));

  const current = repo?.repo ? (repo as SpaceRepoDTO & { repo: string }) : null;
  return (
    <section className="settings-section space-repo-section" data-testid="space-github">
      <h2>GitHub</h2>
      <p className="settings-help">The repository this space's work lands in. Its pull requests link themselves to the tasks whose refs they name.</p>
      {connected === false && (
        <div className="banner space-repo-note" role="note">
          GitHub isn't connected for this instance, so pull requests aren't read.{" "}
          {canConnect ? <a href={CONNECTION_SETTINGS}>Connect it in the GitHub settings.</a> : "An admin connects it."}
        </div>
      )}
      {error && (
        // Before a first good read the error stays with Retry below it, so dismissing it can't leave "Loading…" for good.
        <div className="banner error" role="alert" onClick={() => repo !== null && setError(null)}>
          {error.text}
        </div>
      )}
      {repo === null ? (
        error ? (
          <button className="btn small" onClick={() => (setError(null), setRetry((r) => r + 1))}>
            Retry
          </button>
        ) : (
          <div className="empty small">Loading…</div>
        )
      ) : current && !editing ? (
        <SpaceRepoCard key={current.repo} repo={current} busy={busy} admin={admin} canChange={connected !== false} onChange={() => (setError(null), setEditing(true))} onClear={() => run(() => client.clearSpaceRepo(spaceKey))} />
      ) : !admin ? (
        <p className="settings-help muted">No repository is set for this space. An admin sets it here.</p>
      ) : connected === false ? (
        <p className="settings-help muted">No repository is set for this space. Connect GitHub first, then set it here.</p>
      ) : (
        <SpaceRepoForm key={current?.repo ?? ""} current={current?.repo} busy={busy} onSave={save} onCancel={current ? () => (setError(null), setEditing(false)) : undefined} />
      )}
    </section>
  );
}
