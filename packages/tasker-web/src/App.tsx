import { useEffect, useState } from "react";
import { AuthRequired, session } from "./api";
import { SignIn } from "./components/SignIn";
import { Workspace } from "./Workspace";

export type { Route, ViewKind } from "./route";

/** Shows the sign-in screen whenever the server answers 401 (token mode). */
export function App() {
  const [signedOut, setSignedOut] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    // Catch 401s from any action (comments, drag & drop, ...) that isn't handled locally.
    const onAuth = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof AuthRequired) {
        e.preventDefault();
        setSignedOut(true);
      }
    };
    window.addEventListener("unhandledrejection", onAuth);
    return () => window.removeEventListener("unhandledrejection", onAuth);
  }, []);

  if (signedOut)
    return (
      <SignIn
        onSignedIn={() => {
          setSignedOut(false);
          setGeneration((g) => g + 1);
        }}
      />
    );
  const signOut = session.get()
    ? () => {
        session.set(null);
        setSignedOut(true);
      }
    : undefined;
  return <Workspace key={generation} onAuthRequired={() => setSignedOut(true)} onSignOut={signOut} />;
}
