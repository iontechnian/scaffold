import { useState } from "react";
import type { SpaceRepoDTO } from "../../api/space-repos";
import { timeAgo } from "../../util";

interface Props {
  repo: SpaceRepoDTO & { repo: string };
  busy: boolean;
  /** Whether the caller may change it: admins get Change and Clear (asked twice). */
  admin: boolean;
  /** Changing needs the connection, so Change is offered only while GitHub is connected. */
  canChange: boolean;
  onChange: () => void;
  /** Clears the repo; resolves once answered, true when it worked. */
  onClear: () => Promise<boolean>;
}

/** A space's repo as Space settings shows it (GH-11, github.md §4): a link to it on GitHub, its default branch, who set it and when. */
export function SpaceRepoCard({ repo: r, busy, admin, canChange, onChange, onClear }: Props) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="github-connection space-repo" data-testid="space-repo">
      <div className="github-connection-head">
        <span className="github-login">
          <a href={r.url ?? `https://github.com/${r.repo}`} target="_blank" rel="noreferrer">
            {r.repo}
          </a>
        </span>
        {admin && (
          <div className="token-actions">
            {confirming ? (
              <>
                <button className="btn small primary danger" disabled={busy} onClick={() => void onClear().then(() => setConfirming(false))}>
                  Clear repository
                </button>
                <button className="btn small" disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                {canChange && (
                  <button className="btn small" disabled={busy} onClick={onChange}>
                    Change
                  </button>
                )}
                <button className="btn small" disabled={busy} onClick={() => setConfirming(true)}>
                  Clear
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <dl className="github-facts">
        <dt>Default branch</dt>
        <dd>{r.default_branch ? <code>{r.default_branch}</code> : <span className="muted">—</span>}</dd>
        <dt>Set</dt>
        <dd title={r.set_at ? new Date(r.set_at).toLocaleString() : undefined}>
          {r.set_at ? timeAgo(r.set_at) : "—"}
          {r.set_by && ` by ${r.set_by}`}
        </dd>
      </dl>
    </div>
  );
}
