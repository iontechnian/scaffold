import { useState } from "react";
import { api, session } from "../api";
import { Icon } from "../util";

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="signin">
      <form
        className="modal"
        onSubmit={async (e) => {
          e.preventDefault();
          const t = token.trim();
          if (!t) return;
          setBusy(true);
          setError(null);
          try {
            await api.signIn(t);
            session.set(t);
            onSignedIn();
          } catch (err: any) {
            setError(err.message);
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
          <span className="brand-sub">tasker</span>
        </div>
        <p className="signin-text">
          This server requires an access token. Ask whoever runs it to issue you one with <code>scaffold-admin token create &lt;you&gt;</code>.
        </p>
        <label className="field">
          <span>Access token</span>
          <input autoFocus type="password" autoComplete="off" placeholder="scf_…" value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button className="btn primary" disabled={busy || !token.trim()}>
            Sign in
          </button>
        </footer>
      </form>
    </div>
  );
}
