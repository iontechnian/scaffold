import { useState } from "react";
import { Icon } from "../../util";

/**
 * Masked by CSS where the browser can, rather than `type="password"`, so no password manager offers to
 * save the token (decisions.md D63: never kept outside the server). Elsewhere a password field, with the
 * hints that tell browsers and managers it isn't a login.
 */
const MASK_BY_CSS = typeof CSS !== "undefined" && CSS.supports("-webkit-text-security", "disc");

interface Props {
  /** Replacing a connected token rather than making the first connection. */
  reconnect: boolean;
  busy: boolean;
  /** Connects with the token; true when GitHub accepted it, so the field is cleared. */
  onConnect: (token: string) => Promise<boolean>;
}

/** The token field: a password input whose value is sent once and never shown again (decisions.md D63). */
export function GitHubConnectForm({ reconnect, busy, onConnect }: Props) {
  const [token, setToken] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await onConnect(token.trim())) setToken("");
  };
  return (
    <form className="token-form github-connect-form" onSubmit={submit}>
      <label className="field">
        <span>{reconnect ? "New token" : "Token"}</span>
        <input
          type={MASK_BY_CSS ? "text" : "password"}
          className={MASK_BY_CSS ? "masked" : undefined}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="github_pat_…"
          autoComplete={MASK_BY_CSS ? "off" : "new-password"}
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          aria-label="GitHub token"
        />
      </label>
      <div className="token-form-actions">
        <button className="btn primary" disabled={busy || !token.trim()}>
          <Icon name="link" size={14} /> {busy ? "Checking with GitHub…" : reconnect ? "Replace token" : "Connect"}
        </button>
      </div>
    </form>
  );
}
