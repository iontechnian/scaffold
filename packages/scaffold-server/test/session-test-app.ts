// The server's /api in token mode, as index.ts mounts it, for the session and user route tests
// (PLAT-16), with helpers that sign in and send requests with a cookie or a token like a browser
// or a script would.
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import type { ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";

export const ORIGIN = "http://scaffold.test";

export function tokenModeApp(svc: ServerScaffold) {
  const app = new Hono<Env>();
  app.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  app.use("/api/*", createAuthenticate(svc, "token", new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(app);
  return app;
}

export interface CallOptions {
  method?: string;
  body?: unknown;
  /** The session id to send in the cookie. */
  cookie?: string;
  token?: string;
  /** Send `X-Scaffold-Request: 1`, as the web client does; default true. */
  csrf?: boolean;
  headers?: Record<string, string>;
  url?: string;
  /** The socket's peer address, as the Node server would give it (default: no socket). */
  peer?: string;
}

export async function call(app: Hono<Env>, path: string, opts: CallOptions = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...opts.headers };
  if (opts.csrf !== false) headers["X-Scaffold-Request"] = "1";
  if (opts.cookie) headers.Cookie = `scaffold_session=${opts.cookie}`;
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await app.request(`${opts.url ?? ORIGIN}${path}`, { method: opts.method ?? "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, opts.peer === undefined ? undefined : { incoming: { socket: { remoteAddress: opts.peer, remotePort: 50000, remoteFamily: opts.peer.includes(":") ? "IPv6" : "IPv4" } } });
  const setCookie = res.headers.getSetCookie().find((h) => h.startsWith("scaffold_session=")) ?? null;
  return { status: res.status, headers: res.headers, setCookie, body: (await res.json()) as any };
}

/** The session id a Set-Cookie header sets ("" when it clears the cookie). */
export const cookieValue = (setCookie: string | null) => setCookie?.match(/^scaffold_session=([^;]*)/)?.[1] ?? null;

/** Sign in and return the session id from the cookie. */
export async function signIn(app: Hono<Env>, username: string, password: string): Promise<string> {
  const res = await call(app, "/api/session", { method: "POST", body: { username, password } });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  return cookieValue(res.setCookie)!;
}
