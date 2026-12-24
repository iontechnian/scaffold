import { useEffect, useState } from "react";
import { api, ApiError, AuthRequired, type CliLoginDTO, type Overview } from "../../api";
import { CliLoginRequest } from "./CliLoginRequest";

const message = (e: unknown) => (e instanceof ApiError ? (e.hint ? `${e.message} ${e.hint}` : e.message) : String((e as Error)?.message ?? e));

interface Props {
  you: Overview["you"] | undefined;
  /** The code from the link `scaffold login` opened. */
  code: string | undefined;
  onAuthRequired: () => void;
}

/** What happened to a decided request, for the page after the decision (or on a reload). */
function decided(r: CliLoginDTO, me: string): string {
  const by = r.decided_by === me ? "You" : r.decided_by;
  return r.status === "approved"
    ? `${by} approved this sign-in. Go back to your terminal: the CLI receives its token there and is signed in. You can revoke the token under Access tokens.`
    : `${by} denied this sign-in. The CLI gets no token.`;
}

/**
 * The page `scaffold login` opens (`view=cli-login&code=...`, PLAT-22, decisions.md D97): the
 * signed-in person approves or denies a CLI's request for a token of theirs. The token itself goes
 * only to the CLI. People signed in as themselves only, as on the Access tokens screen (D50).
 */
export function CliLoginPage({ you, code, onAuthRequired }: Props) {
  const [request, setRequest] = useState<CliLoginDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canApprove = !!you && you.kind === "human" && !you.via;
  const fail = (e: unknown) => (e instanceof AuthRequired ? onAuthRequired() : setError(message(e)));

  useEffect(() => {
    setRequest(null);
    setError(null);
    if (!canApprove || !code) return;
    let cancelled = false;
    api.cliLogin(code).then(
      (r) => !cancelled && setRequest(r),
      (e) => !cancelled && fail(e),
    );
    return () => {
      cancelled = true;
    };
  }, [code, canApprove]);

  const decide = async (fn: () => Promise<CliLoginDTO>) => {
    setBusy(true);
    setError(null);
    try {
      setRequest(await fn());
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="topbar">
        <div className="crumbs">
          <h1>Sign in the scaffold CLI</h1>
        </div>
      </header>
      <div className="settings cli-login">
        {error && <div className="banner error">{error}</div>}
        {!you ? (
          <div className="empty small">Loading…</div>
        ) : !canApprove ? (
          <div className="banner">A CLI sign-in is approved by a person signed in as themselves; {you.id} is {you.via ? `used through ${you.via}` : "an agent"}.</div>
        ) : !code ? (
          <div className="banner">This link has no sign-in code. Run <code>scaffold login &lt;url&gt;</code> again and open the link it prints.</div>
        ) : request === null ? (
          !error && <div className="empty small">Loading…</div>
        ) : (
          <section className="settings-section">
            {request.status === "pending" ? (
              <CliLoginRequest
                request={request}
                me={you.id}
                role={you.role}
                busy={busy}
                onApprove={(input) => decide(() => api.approveCliLogin(request.user_code, input))}
                onDeny={() => decide(() => api.denyCliLogin(request.user_code))}
              />
            ) : (
              <p className="settings-help">{decided(request, you.id)}</p>
            )}
          </section>
        )}
      </div>
    </>
  );
}
