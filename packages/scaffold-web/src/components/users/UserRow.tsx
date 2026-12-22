import { useState } from "react";
import type { UserDTO } from "../../api";
import { Avatar, timeAgo } from "../../util";

interface Props {
  user: UserDTO;
  me: string;
  busy: boolean;
  onResetPassword: (user: UserDTO) => void;
  onDisable: (id: string) => void;
  onEnable: (id: string) => void;
}

/**
 * One user: name, username and role, when their password changed and when they were last seen, and Reset
 * password, Disable (asked twice: it ends their sessions and revokes their tokens) or Enable. Your own row
 * has neither: you change your password from the sidebar, and another admin disables you.
 */
export function UserRow({ user: u, me, busy, onResetPassword, onDisable, onEnable }: Props) {
  const [confirming, setConfirming] = useState(false);
  const exact = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : undefined);
  const mine = u.id === me;
  return (
    <div className={`token-row${u.disabled ? " revoked" : ""}`} data-testid="user-row">
      <div className="token-who">
        <Avatar id={u.id} kind="human" name={u.display_name} size={22} />
        <div className="token-names">
          <span className="token-actor">
            {u.display_name || u.id}
            {mine && <span className="token-badge">you</span>}
            <span className={`token-badge role-${u.role}`}>{u.role}</span>
          </span>
          <span className="muted small">{u.id}</span>
        </div>
      </div>
      <div className="token-dates muted small">
        <span title={exact(u.last_seen_at)}>{u.last_seen_at ? `Last seen ${timeAgo(u.last_seen_at)}` : "Never signed in"}</span>
        <span title={exact(u.password_changed_at)}>Password set {timeAgo(u.password_changed_at)}</span>
      </div>
      <div className="token-actions">
        {u.disabled ? (
          <>
            <span className="token-badge revoked" title={exact(u.disabled_at)}>
              Disabled{u.disabled_at ? ` ${timeAgo(u.disabled_at)}` : ""}
            </span>
            <button className="btn small" disabled={busy} onClick={() => onEnable(u.id)}>
              Enable
            </button>
          </>
        ) : mine ? null : confirming ? (
          <>
            <button className="btn small primary danger" disabled={busy} onClick={() => onDisable(u.id)}>
              Disable and revoke their tokens
            </button>
            <button className="btn small" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="btn small" disabled={busy} aria-label={`Reset password for ${u.display_name || u.id}`} onClick={() => onResetPassword(u)}>
              Reset password
            </button>
            <button className="btn small" disabled={busy} onClick={() => setConfirming(true)}>
              Disable
            </button>
          </>
        )}
      </div>
    </div>
  );
}
