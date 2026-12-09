import { useEffect, useRef, useState } from "react";
import { api, type GitHubConnectionDTO, type GitHubConnectionSummaryDTO, type Overview } from "../../api";
import type { GitHubConnectionClient } from "../../api/github";
import { failureMessage } from "../../api-failure";
import { canManageGitHub } from "./can-manage-github";
import { GitHubConnectForm } from "./GitHubConnectForm";
import { GitHubConnectionCard } from "./GitHubConnectionCard";
import { GitHubPermissions } from "./GitHubPermissions";

interface Props {
  you: Overview["you"] | undefined;
  tick: number;
  onAuthRequired: () => void;
  /** The requests this screen makes; the app's `api` by default, a stub in stories. */
  client?: GitHubConnectionClient;
}

const isFull = (c: GitHubConnectionDTO | GitHubConnectionSummaryDTO): c is GitHubConnectionDTO => "status" in c;

/**
 * GitHub (GH-10, docs/suite/github.md §3 and §10): the instance's connection, for admins next to Access
 * tokens. Connect by pasting a token (verified with GitHub, then never shown again), see whose it is, its
 * state, last four characters, scopes and expiry, reconnect when it is locked or expired, and disconnect.
 * The per-repo sync status joins it with sync (GH-7).
 */
export function GitHubPage({ you, tick, onAuthRequired, client = api }: Props) {
  const [conn, setConn] = useState<GitHubConnectionDTO | GitHubConnectionSummaryDTO | null>(null);
  // Where a failure shows: by the token field for a connect, at the top for anything else.
  const [error, setError] = useState<{ text: string; at: "page" | "connect" } | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped by Retry when the first read failed, to read again.
  const [retry, setRetry] = useState(0);
  const canManage = canManageGitHub(you);
  // The latest callback, so a new function from the parent neither reloads the screen nor goes stale in a load.
  const authRequired = useRef(onAuthRequired);
  authRequired.current = onAuthRequired;
  const shown = useRef(error);
  shown.current = error;

  const fail = (e: unknown, at: "page" | "connect") => {
    const text = failureMessage(e, () => authRequired.current());
    setError(text === null ? null : { text, at });
  };
  // Only the latest load's answer is kept, so a slow read can't overwrite what a connect just returned.
  const latest = useRef(0);
  useEffect(() => {
    if (!canManage) return;
    const n = ++latest.current;
    void client.githubConnection().then(
      (c) => n === latest.current && setConn(c),
      // A failed reload leaves a connect's refusal where it is, by the token field.
      (e) => n === latest.current && shown.current?.at !== "connect" && fail(e, "page"),
    );
  }, [tick, canManage, client, retry]);

  /** Runs one change and shows what it returned; true when it worked. */
  const run = async (fn: () => Promise<GitHubConnectionDTO>, at: "page" | "connect") => {
    latest.current++;
    setBusy(true);
    setError(null);
    try {
      setConn(await fn());
      // A reload that started while the change was in flight may have read the state before it: drop it.
      latest.current++;
      return true;
    } catch (e) {
      fail(e, at);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const connected = conn && isFull(conn) && conn.connected ? conn : null;
  return (
    <>
      <header className="topbar">
        <div className="crumbs">
          <h1>GitHub</h1>
        </div>
      </header>
      <div className="settings github">
        {error?.at === "page" && <ErrorBanner text={error.text} onClose={() => setError(null)} />}
        {!you ? (
          <div className="empty small">Loading…</div>
        ) : !canManage ? (
          <div className="banner">The GitHub connection is managed by admins signed in as themselves.</div>
        ) : conn === null ? (
          error ? (
            <button className="btn small" onClick={() => (setError(null), setRetry((r) => r + 1))}>
              Retry
            </button>
          ) : (
            <div className="empty small">Loading…</div>
          )
        ) : (
          <>
            <section className="settings-section">
              <h2>Connection</h2>
              <p className="settings-help">
                One token for the whole instance, used to read the pull requests of each space's repository. It is stored encrypted under <code>SCAFFOLD_SECRET_KEY</code> and never shown again.
              </p>
              {connected ? <GitHubConnectionCard key={`${connected.connected_at}:${connected.token_last4}`} connection={connected} busy={busy} onDisconnect={() => run(() => client.disconnectGitHub(), "page")} /> : <p className="settings-help">GitHub isn't connected.</p>}
            </section>
            <section className="settings-section">
              <h2>{connected ? "Replace the token" : "Connect GitHub"}</h2>
              <GitHubPermissions />
              {error?.at === "connect" && <ErrorBanner text={error.text} onClose={() => setError(null)} />}
              <GitHubConnectForm reconnect={!!connected} busy={busy} onConnect={(token) => run(() => client.connectGitHub(token), "connect")} />
            </section>
          </>
        )}
      </div>
    </>
  );
}

const ErrorBanner = ({ text, onClose }: { text: string; onClose: () => void }) => (
  <div className="banner error" role="alert" onClick={onClose}>
    {text}
  </div>
);
