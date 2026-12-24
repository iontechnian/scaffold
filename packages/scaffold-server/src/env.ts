import type { Hono } from "hono";
import type { ServerScaffold } from "./modules.js";

/** How the auth middleware authenticated a request: by `token`, by the `session` cookie (with its id and expiry), or not at all (signing in and the other narrow exceptions in auth.ts). */
export type RequestAuth = { method: "token" } | { method: "session"; session: string; expires_at: string } | { method: "none" };

/**
 * Per-request variables: `svc` is the caller's scope (every module's services), set by the auth
 * middleware. Routes must use it. `auth` says how the caller was authenticated (`routes/session.ts`
 * reads it).
 */
export type Env = { Variables: { svc: ServerScaffold; auth: RequestAuth } };
export type App = Hono<Env>;
