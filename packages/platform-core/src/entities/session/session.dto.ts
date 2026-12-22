import type { Actor } from "../actor/actor.dto.js";
import type { Role } from "../actor/role.js";

/** Who a session cookie authenticates as (`SessionService.authenticate`). */
export interface SessionIdentity {
  actor: Actor;
  /** The user's role (decisions.md D87 (6)). */
  role: Role;
  expires_at: string;
  /** Whether this request renewed the session's expiry, so the cookie should be sent again with it. */
  renewed: boolean;
}

/** Where a sign-in attempt comes from: its user agent (logged) and client address (throttled, PLAT-25). */
export interface SignInClient {
  user_agent?: string | null;
  ip?: string | null;
}

/** A new session (`SessionService.signIn`): `id` goes in the cookie and is never shown again. */
export interface NewSession {
  id: string;
  actor: Actor;
  role: Role;
  expires_at: string;
}

/** `GET /api/session`: who the request is signed in as, and how. */
export interface SessionDTO {
  actor: { id: string; kind: string; display_name: string | null };
  role: Role;
  /** Set when acting as a persona: the real connection. */
  via: string | null;
  /** `session`: the cookie from signing in; `token`: a bearer token; `none`: the server's `none` auth mode. */
  method: "session" | "token" | "none";
  /** When the session ends unless it is used again; null for a token. */
  expires_at: string | null;
}
