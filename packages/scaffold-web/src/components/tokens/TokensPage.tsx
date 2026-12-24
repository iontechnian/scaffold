import { useEffect, useRef, useState } from "react";
import { api, ApiError, AuthRequired, type AccessTokenDTO, type Overview } from "../../api";
import type { CreatedToken } from "../../api/tokens";
import { AgentTokenForm } from "./AgentTokenForm";
import { CliTokenForm } from "./CliTokenForm";
import { IssueTokenForm } from "./IssueTokenForm";
import { SecretDialog } from "./SecretDialog";
import { TokenRow } from "./TokenRow";

const message = (e: unknown) => (e instanceof ApiError ? (e.hint ? `${e.message} ${e.hint}` : e.message) : String((e as Error)?.message ?? e));

interface Props {
  you: Overview["you"] | undefined;
  tick: number;
  onAuthRequired: () => void;
}

/**
 * Access tokens (TASKER-7, decisions.md D50): your tokens and your agents', a token for your own
 * Claude Code, a token for the scaffold CLI (PLAT-26), and for an admin everyone's tokens and a token for anyone. A new secret is shown once.
 */
export function TokensPage({ you, tick, onAuthRequired }: Props) {
  const [tokens, setTokens] = useState<AccessTokenDTO[] | null>(null);
  const [all, setAll] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const isAdmin = you?.role === "admin";
  const canManage = !!you && you.kind === "human" && !you.via;

  const fail = (e: unknown) => (e instanceof AuthRequired ? onAuthRequired() : setError(message(e)));
  // Only the latest request's answer is shown, so a slow reply for an old filter can't overwrite a newer one.
  const latest = useRef(0);
  const load = () => {
    if (!canManage) return;
    const n = ++latest.current;
    void api.tokens({ all: all && isAdmin, revoked }).then(
      (ts) => n === latest.current && setTokens(ts),
      (e) => n === latest.current && fail(e),
    );
  };
  useEffect(load, [all, revoked, tick, canManage]);

  /** Runs one change, shows its error, reloads the list; true when it worked. */
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
      load();
    }
  };
  const create = (fn: () => Promise<CreatedToken>) => run(async () => setCreated(await fn()));

  return (
    <>
      <header className="topbar">
        <div className="crumbs">
          <h1>Access tokens</h1>
        </div>
      </header>
      <div className="settings tokens">
        {error && <div className="banner error" onClick={() => setError(null)}>{error}</div>}
        {!you ? (
          <div className="empty small">Loading…</div>
        ) : !canManage ? (
          <div className="banner">Tokens are managed by people signed in as themselves; {you.id} is {you.via ? `used through ${you.via}` : "an agent"}.</div>
        ) : (
          <>
            <section className="settings-section">
              <h2>Connect your Claude Code</h2>
              <p className="settings-help">
                Creates an agent token that works for you: the agent can use your personas, and shows as working for {you.id}. The secret is shown once.
              </p>
              <AgentTokenForm me={you.id} isAdmin={isAdmin} busy={busy} onCreate={(input) => create(() => api.createAgentToken(input))} />
            </section>
            <section className="settings-section">
              <h2>Use the scaffold CLI</h2>
              <p className="settings-help">
                Creates a token that signs in as you, {you.id}, to paste into <code>scaffold login &lt;url&gt; --token</code>. It acts with the role you choose: yours or a lower one. The secret is shown once. Or run <code>scaffold login &lt;url&gt;</code> on a terminal and approve its token in the browser, with no token to paste.
              </p>
              <CliTokenForm role={you.role} busy={busy} onCreate={(input) => create(() => api.createCliToken(input))} />
            </section>
            {isAdmin && (
              <section className="settings-section">
                <h2>Issue a token</h2>
                <p className="settings-help">For someone else or an automation, as <code>scaffold token create --issue</code> does. Admins only.</p>
                <IssueTokenForm busy={busy} onIssue={(input) => create(() => api.issueToken(input))} />
              </section>
            )}
            <section className="settings-section">
              <div className="tokens-head">
                <h2>{all && isAdmin ? "Everyone's tokens" : "Your tokens and your agents'"}</h2>
                <div className="tokens-filters">
                  {isAdmin && (
                    <label className="toggle">
                      <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Everyone's
                    </label>
                  )}
                  <label className="toggle">
                    <input type="checkbox" checked={revoked} onChange={(e) => setRevoked(e.target.checked)} /> Revoked
                  </label>
                </div>
              </div>
              {tokens === null ? (
                <div className="empty small">Loading…</div>
              ) : tokens.length === 0 ? (
                <p className="settings-help">No tokens{revoked ? "" : " in use"}.</p>
              ) : (
                <div className="token-rows">
                  {tokens.map((t) => (
                    <TokenRow key={t.id} token={t} me={you.id} busy={busy} onRevoke={(id) => run(() => api.revokeToken(id))} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
      {created && <SecretDialog created={created} me={you?.id} onClose={() => setCreated(null)} />}
    </>
  );
}
