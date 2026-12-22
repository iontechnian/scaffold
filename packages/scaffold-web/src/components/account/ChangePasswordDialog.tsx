import { useState } from "react";
import { api } from "../../api";
import { failureMessage } from "../../api-failure";
import { Icon } from "../../util";

interface Props {
  onClose: () => void;
  onAuthRequired: () => void;
}

/**
 * Change your own password (PLAT-17, decisions.md D87 (4)): the current one, then the new one twice.
 * The server signs out your other sessions and keeps this one; the dialog says so when it's done.
 */
export function ChangePasswordDialog({ onClose, onAuthRequired }: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const mismatch = !!repeat && next !== repeat;
  const ready = !!current && !!next && next === repeat;

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        aria-label="Change password"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (done) return onClose();
          if (!ready || busy) return;
          setBusy(true);
          setError(null);
          try {
            await api.changePassword({ current_password: current, new_password: next });
            setDone(true);
          } catch (err) {
            setError(failureMessage(err, onAuthRequired));
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>Change password</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        {done ? (
          <p className="signin-text" role="status">
            Your password is changed. Your other sessions are signed out; this one stays signed in.
          </p>
        ) : (
          <>
            <label className="field">
              <span>Current password</span>
              <input autoFocus type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </label>
            <label className="field">
              <span>New password</span>
              <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            </label>
            <label className="field">
              <span>New password again</span>
              <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-invalid={mismatch} />
            </label>
            <p className="settings-help">At least 8 characters. Your other sessions will be signed out.</p>
            {mismatch && <div className="banner error">The new passwords don't match.</div>}
            {error && (
              <div className="banner error" role="alert">
                {error}
              </div>
            )}
          </>
        )}
        <footer>
          {done ? (
            <button className="btn primary">Done</button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy || !ready}>
                Change password
              </button>
            </>
          )}
        </footer>
      </form>
    </div>
  );
}
