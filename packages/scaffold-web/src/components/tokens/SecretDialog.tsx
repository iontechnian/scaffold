import { useState } from "react";
import type { CreatedToken } from "../../api/tokens";
import { claudeMcpAdd, mcpJson } from "../../access-tokens/mcp-config";
import { CopyButton } from "./CopyButton";

/**
 * The one time a new token's secret is shown (decisions.md D50): the secret, and for an agent token
 * a ready-to-paste `.mcp.json` or `claude mcp add`. Closing it drops the secret; it can't be shown again.
 * A click outside doesn't close it, so the secret isn't lost by accident.
 */
export function SecretDialog({ created, onClose }: { created: CreatedToken; onClose: () => void }) {
  const [format, setFormat] = useState<"json" | "cli">("json");
  const snippet = format === "json" ? mcpJson(location.origin, created.token) : claudeMcpAdd(location.origin, created.token);
  return (
    <div className="overlay">
      <div className="modal token-secret" role="dialog" aria-modal="true" aria-labelledby="token-secret-title">
        <header>
          <h2 id="token-secret-title">Token for {created.actor}</h2>
        </header>
        <p className="settings-help">
          Copy it now: it's shown only this once and isn't stored. If you lose it, revoke it and create another.
          {created.owner && ` The agent works for ${created.owner} and can use their personas.`}
        </p>
        <div className="secret-row">
          <code className="secret" data-testid="token-secret">{created.token}</code>
          <CopyButton text={created.token} />
        </div>
        {created.actor_kind === "agent" ? (
          <>
            <div className="snippet-head">
              <span>Connect Claude Code</span>
              <div className="segmented">
                <button type="button" className={format === "json" ? "on" : ""} onClick={() => setFormat("json")}>.mcp.json</button>
                <button type="button" className={format === "cli" ? "on" : ""} onClick={() => setFormat("cli")}>claude mcp add</button>
              </div>
            </div>
            <pre className="snippet">{snippet}</pre>
            <div className="snippet-foot">
              <small className="muted small">
                {format === "json" ? "Put it in your project's .mcp.json (keep that file out of git), then reconnect with /mcp." : "Run it in your project's directory; add --scope user to use it everywhere."}
              </small>
              <CopyButton text={snippet} />
            </div>
          </>
        ) : (
          <p className="settings-help">
            It's for scripts and the API: send it as <code>Authorization: Bearer &lt;token&gt;</code>. People sign in to the web app with a username and password instead; an admin creates one on the Users screen (or with <code>POST /api/users</code>).
          </p>
        )}
        <footer>
          <button type="button" className="btn primary" onClick={onClose}>
            Done, I've copied it
          </button>
        </footer>
      </div>
    </div>
  );
}
