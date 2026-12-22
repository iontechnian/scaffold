import { useState } from "react";
import type { UserDTO } from "../../api";
import { failureMessage } from "../../api-failure";
import { Icon } from "../../util";

interface Props {
  user: UserDTO;
  /** Sets the password; the dialog closes when it resolves and shows why when it rejects. */
  onReset: (password: string) => Promise<void>;
  onClose: () => void;
  onAuthRequired: () => void;
}

/** Reset a user's password (admins only), like `scaffold user reset-password`; it signs them out everywhere. */
export function ResetPasswordDialog({ user, onReset, onClose, onAuthRequired }: Props) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = user.display_name || user.id;
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        aria-label={`Reset ${name}'s password`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!password || busy) return;
          setBusy(true);
          setError(null);
          try {
            await onReset(password);
            onClose();
          } catch (err) {
            setError(failureMessage(err, onAuthRequired));
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>Reset {name}'s password</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <p className="settings-help">
          {name} is signed out everywhere and signs in again with this password. Tell it to them yourself; they can change it once signed in.
        </p>
        <label className="field">
          <span>New password</span>
          <input autoFocus type="password" autoComplete="new-password" placeholder="at least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !password}>
            Reset password
          </button>
        </footer>
      </form>
    </div>
  );
}
