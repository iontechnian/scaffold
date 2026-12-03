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

/** Thrown on HTTP 401: the server runs in token mode and we have no valid token. */
export class AuthRequired extends ApiError {}

// Access token for servers running with SCAFFOLD_AUTH=token (e.g. the Docker image).
// Wrapped in try/catch: storage can be unavailable (private mode, blocked site data).
const TOKEN_KEY = "scaffold.token";
// The key before the server was renamed to `scaffold` (DOCS-11, decisions.md D40). A token stored
// under it is moved to TOKEN_KEY on the first read, so nobody is signed out and no copy is left behind.
const LEGACY_TOKEN_KEY = "scaffold-tasker.token";
export const session = {
  get(): string | null {
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
      if (legacy === null) return token;
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      if (token !== null) return token;
      localStorage.setItem(TOKEN_KEY, legacy);
      return legacy;
    } catch {
      return null;
    }
  },
  set(token: string | null) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export async function req<T>(method: string, path: string, body?: unknown, token = session.get()): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  if (res.status === 401) throw new AuthRequired(data?.message ?? "Sign in required.", data?.hint);
  if (!res.ok) throw new ApiError(data?.message ?? res.statusText, data?.hint, data?.details, data?.error);
  return data as T;
}

export const enc = encodeURIComponent;
