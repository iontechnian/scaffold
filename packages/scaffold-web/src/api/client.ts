export class ApiError extends Error {
  constructor(
    message: string,
    public hint?: string,
    /** Structured error details from the server, e.g. { tasks_using_status } when deleting a status. */
    public details?: unknown,
    /** The server's error code, e.g. "CONFLICT" when a save hit someone else's edit. */
    public code?: string,
  ) {
    super(message);
  }
}

/** Thrown on HTTP 401: nobody is signed in, or the session has ended. */
export class AuthRequired extends ApiError {}

/** Thrown on HTTP 429: too many failed sign-ins; `retryAfter` is the wait in seconds (PLAT-25). */
export class RateLimited extends ApiError {
  constructor(message: string, hint: string | undefined, public retryAfter: number | null) {
    super(message, hint, undefined, "RATE_LIMITED");
  }
}

// Where the web app kept an access token before it signed people in with a session cookie
// (PLAT-17, decisions.md D87 (2)), and the key before that (DOCS-11, D40). Nothing reads them now.
const OLD_TOKEN_KEYS = ["scaffold.token", "scaffold-tasker.token"];

/**
 * Removes a token an older version of the app left in this browser, once at startup, without reading it.
 * Wrapped in try/catch: storage can be unavailable (private mode, blocked site data).
 */
export function forgetStoredToken(): void {
  try {
    for (const key of OLD_TOKEN_KEYS) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/**
 * One request to the server. It authenticates with the session cookie (`credentials: "same-origin"`),
 * and `X-Scaffold-Request: 1` on every call is what the server's CSRF check asks of a cookie-authenticated
 * change (D87 (2)); it never sends a token.
 */
export async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "x-scaffold-request": "1" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, { method, headers, credentials: "same-origin", body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  if (res.status === 401) throw new AuthRequired(data?.message ?? "Sign in required.", data?.hint);
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after"));
    throw new RateLimited(data?.message ?? "Too many attempts.", data?.hint, Number.isFinite(wait) && wait > 0 ? wait : null);
  }
  if (!res.ok) throw new ApiError(data?.message ?? res.statusText, data?.hint, data?.details, data?.error);
  return data as T;
}

export const enc = encodeURIComponent;
