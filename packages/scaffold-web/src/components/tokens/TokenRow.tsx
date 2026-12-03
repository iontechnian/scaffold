import { useState } from "react";
import type { AccessTokenDTO } from "../../api";
import { Avatar, timeAgo } from "../../util";

interface Props {
  token: AccessTokenDTO;
  me: string;
  busy: boolean;
  onRevoke: (id: string) => void;
}

/** One token: whose it is, its label and role, when it was created and last used, and Revoke (asked twice). */
export function TokenRow({ token: t, me, busy, onRevoke }: Props) {
  const [confirming, setConfirming] = useState(false);
  const exact = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : undefined);
  return (
    <div className={`token-row${t.revoked_at ? " revoked" : ""}`} data-testid="token-row">
      <div className="token-who">
        <Avatar id={t.actor} kind={t.actor_kind} size={22} />
        <div className="token-names">
          <span className="token-actor">
            {t.actor}
            {t.actor === me && <span className="token-badge">you</span>}
            <span className={`token-badge role-${t.role}`}>{t.role}</span>
          </span>
          <span className="muted small">
            {t.actor_kind}
            {t.owner && ` · works for ${t.owner}`}
            {t.label && ` · ${t.label}`}
          </span>
        </div>
      </div>
      <div className="token-dates muted small">
        <span title={exact(t.created_at)}>Created {timeAgo(t.created_at)}</span>
        <span title={exact(t.last_used_at)}>{t.last_used_at ? `Last used ${timeAgo(t.last_used_at)}` : "Never used"}</span>
      </div>
      <div className="token-actions">
        {t.revoked_at ? (
          <span className="token-badge revoked" title={exact(t.revoked_at)}>Revoked {timeAgo(t.revoked_at)}</span>
        ) : confirming ? (
          <>
            <button className="btn small primary danger" disabled={busy} onClick={() => onRevoke(t.id)}>
              Revoke{t.actor === me ? " (signs out its users)" : ""}
            </button>
            <button className="btn small" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn small" disabled={busy} onClick={() => setConfirming(true)}>
            Revoke
          </button>
        )}
      </div>
    </div>
  );
}
