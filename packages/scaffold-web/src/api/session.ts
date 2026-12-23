import { req } from "./client";
import type { SessionDTO, SignInInput } from "./types";

// Signing in to the web app (PLAT-16/PLAT-17, decisions.md D87 (2)): the server sets and clears an httpOnly session cookie.
export const sessionApi = {
  /** Who is signed in, and how (`method`: "session" for the cookie). A 401 when nobody is. */
  session: () => req<SessionDTO>("GET", "/api/session"),
  /** Signs in with a username and password; the cookie comes with the answer. */
  signIn: (input: SignInInput) => req<SessionDTO>("POST", "/api/session", input),
  /** Ends this browser's session. */
  signOut: () => req<{ signed_out: boolean }>("DELETE", "/api/session"),
};
