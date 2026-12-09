import { useState } from "react";
import type { GitHubConnectionDTO } from "../../api";
import { timeAgo } from "../../util";

interface Props {
  connection: GitHubConnectionDTO;
  busy: boolean;
  /** Disconnects; resolves once the request is answered, true when it worked. */
  onDisconnect: () => Promise<boolean>;
}

const STATUS_LABEL = { ok: "Connected", locked: "Locked", expired: "Expired" } as const;
const exact = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : undefined);

/**
 * A connected token as an admin sees it (docs/suite/github.md §3): the login, its state (with why it isn't
 * `ok`), the last four characters, scopes and expiry, who connected it and when; Disconnect, asked twice.
 */
export function GitHubConnectionCard({ connection: c, busy, onDisconnect }: Props) {
  const [confirming, setConfirming] = useState(false);
  const status = c.status ?? "ok";
  return (
    <div className={`github-connection status-${status}`} data-testid="github-connection">
      <div className="github-connection-head">
        <span className="github-login">
          {c.login ? (
            <a href={`https://github.com/${c.login}`} target="_blank" rel="noreferrer">
              {c.login}
            </a>
          ) : (
            "Unknown account"
          )}
        </span>
        <span className={`github-status status-${status}`}>{STATUS_LABEL[status]}</span>
        <div className="token-actions">
          {confirming ? (
            <>
              <button className="btn small primary danger" disabled={busy} onClick={() => void onDisconnect().then(() => setConfirming(false))}>
                Disconnect GitHub
              </button>
              <button className="btn small" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button className="btn small" disabled={busy} onClick={() => setConfirming(true)}>
              Disconnect
            </button>
          )}
        </div>
      </div>
      {c.status_reason && <div className="banner error github-status-reason">{c.status_reason}</div>}
      <dl className="github-facts">
        <dt>Token</dt>
        <dd>
          <code>…{c.token_last4 ?? "????"}</code>
        </dd>
        <dt>Scopes</dt>
        <dd>{c.scopes === null ? <span className="muted">Fine-grained token (GitHub reports no scopes)</span> : c.scopes.length ? c.scopes.join(", ") : <span className="muted">none</span>}</dd>
        <dt>Expires</dt>
        <dd title={exact(c.expires_at)}>{c.expires_at ? new Date(c.expires_at).toLocaleDateString() : <span className="muted">Never</span>}</dd>
        <dt>Connected</dt>
        <dd title={exact(c.connected_at)}>
          {c.connected_at ? timeAgo(c.connected_at) : "—"}
          {c.connected_by && ` by ${c.connected_by}`}
        </dd>
        <dt>Verified</dt>
        <dd title={exact(c.verified_at)}>{c.verified_at ? timeAgo(c.verified_at) : "—"}</dd>
      </dl>
    </div>
  );
}
