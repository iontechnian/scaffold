import { useEffect, useState } from "react";
import { api, AuthRequired, type SessionDTO } from "./api";
import { SignIn } from "./components/SignIn";
import { Workspace } from "./Workspace";

export type { Route, ViewKind } from "./route";

/** Where the app is: asking who is signed in, on the sign-in page, or signed in (`method` says how). */
type Auth = { state: "checking" } | { state: "signed-out" } | { state: "signed-in"; method: SessionDTO["method"] | null };

/**
 * Asks who is signed in (`GET /api/session`), then shows the sign-in page or the app (PLAT-17, decisions.md
 * D87 (2)). Any 401 later (an expired session) brings the sign-in page back. Signed in with the cookie, the
 * sidebar offers Sign out and Change password.
 */
export function App() {
  const [auth, setAuth] = useState<Auth>({ state: "checking" });
  const [generation, setGeneration] = useState(0);
  const signedOut = () => setAuth({ state: "signed-out" });
  useEffect(() => {
    api.session().then(
      (s) => setAuth({ state: "signed-in", method: s.method }),
      // Another failure (the server unreachable) is the app's to show; it shows its own errors.
      (e) => setAuth(e instanceof AuthRequired ? { state: "signed-out" } : { state: "signed-in", method: null }),
    );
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
