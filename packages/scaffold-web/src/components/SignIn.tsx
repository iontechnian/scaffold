import { useState } from "react";
import { api, ApiError, type SessionDTO } from "../api";
import { Icon } from "../util";

const message = (e: unknown) => (e instanceof ApiError ? (e.hint ? `${e.message} ${e.hint}` : e.message) : String((e as Error)?.message ?? e));

/**
 * The sign-in page (PLAT-17, decisions.md D87 (2)): a username and password, sent to `POST /api/session`,
 * which sets the session cookie. A refusal, or a lockout after too many failures (429), shows the server's
 * message and hint, and the password is cleared for the next try.
 */
export function SignIn({ onSignedIn }: { onSignedIn: (session: SessionDTO) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !!username.trim() && !!password;
  return (
    <div className="signin">
      <form
        className="modal"
        aria-label="Sign in"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          setError(null);
          try {
            const session = await api.signIn({ username: username.trim(), password });
            onSignedIn(session);
          } catch (err) {
            setPassword("");
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="brand">
          <span className="logo">
            <Icon name="check" size={14} />
          </span>
          <span>scaffold</span>
        </div>
        <p className="signin-text">Sign in with the username and password your admin gave you.</p>
        <label className="field">
          <span>Username</span>
          <input autoFocus name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
        <footer>
          <button className="btn primary" disabled={busy || !ready}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </footer>
        <p className="signin-text small">
          Agents and scripts use access tokens instead; make them under Access tokens once you're signed in.
        </p>
      </form>
    </div>
  );
}
