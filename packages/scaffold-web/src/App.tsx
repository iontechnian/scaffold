import { useEffect, useState } from "react";
import { api, AuthRequired, type SessionDTO } from "./api";
import { SignIn } from "./components/SignIn";
import { sessionRetryDelay } from "./session-retry";
import { clearTaskBlockCache } from "./task-block-cache";
import { Workspace } from "./Workspace";

export type { Route, ViewKind } from "./route";

/** Where the app is: asking who is signed in, on the sign-in page, or signed in (`method` says how). */
type Auth = { state: "checking" } | { state: "signed-out" } | { state: "signed-in"; method: SessionDTO["method"] | null };

/**
 * Asks who is signed in (`GET /api/session`), then shows the sign-in page or the app (PLAT-17, decisions.md
 * D87 (2)), asking again while the answer is unknown. Any 401 later (an expired session) brings the sign-in page back. Signed in with the cookie, the
 * sidebar offers Sign out and Change password.
 */
export function App() {
  const [auth, setAuth] = useState<Auth>({ state: "checking" });
  const [generation, setGeneration] = useState(0);
  // Pages' task lists were resolved as whoever was signed in: none of them carries over to the next person.
  const signedOut = () => {
    clearTaskBlockCache();
    setAuth({ state: "signed-out" });
  };
  // Who is signed in: asked at start and, while the answer is unknown (`method: null`, the server was
  // unreachable or failed), asked again with a growing wait (`sessionRetryDelay`), so Sign out and
  // Change password appear once the server answers. A 401 shows the sign-in page.
  const [attempt, setAttempt] = useState(0);
  const unknown = auth.state === "checking" || (auth.state === "signed-in" && auth.method === null);
  useEffect(() => {
    if (!unknown) return;
    let cancelled = false;
    const check = () =>
      api.session().then(
        (s) => !cancelled && setAuth({ state: "signed-in", method: s.method }),
        // Another failure is the app's to show (it shows its own errors); try again later.
        (e) => {
          if (cancelled) return;
          if (e instanceof AuthRequired) setAuth({ state: "signed-out" });
          else {
            setAuth({ state: "signed-in", method: null });
            setAttempt((n) => n + 1);
          }
        },
      );
    if (attempt === 0) void check();
    const timer = attempt === 0 ? undefined : setTimeout(check, sessionRetryDelay(attempt));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [attempt, unknown]);
  useEffect(() => {
    // Catch 401s from any action (comments, drag & drop, ...) that isn't handled locally.
    const onAuth = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof AuthRequired) {
        e.preventDefault();
        signedOut();
      }
    };
    window.addEventListener("unhandledrejection", onAuth);
    return () => window.removeEventListener("unhandledrejection", onAuth);
  }, []);

  if (auth.state === "checking") return null;
  if (auth.state === "signed-out")
    return (
      <SignIn
        onSignedIn={(s) => {
          clearTaskBlockCache();
          setAttempt(0);
          setAuth({ state: "signed-in", method: s.method });
          setGeneration((g) => g + 1);
        }}
      />
    );
  // A failed sign-out throws for the sidebar to show, so nobody walks away from a session that is still open.
  const signOut =
    auth.method === "session"
      ? async () => {
          try {
            await api.signOut();
          } catch (e) {
            if (!(e instanceof AuthRequired)) throw e;
          }
          signedOut();
        }
      : undefined;
  return <Workspace key={generation} onAuthRequired={signedOut} onSignOut={signOut} />;
}
