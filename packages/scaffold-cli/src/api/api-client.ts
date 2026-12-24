import { ApiError } from "./api-error.js";
import type { Fetch } from "./fetch.js";

/**
 * scaffold's HTTP API with a bearer token (decisions.md D89 (2)): the server checks every call, admin
 * operations included, as for any other caller. Without a token (null) only for the browser
 * sign-in's own calls, which come before the CLI has one (PLAT-22). Errors come back as `ApiError` with the server's
 * code, message and hint.
 */
export class ApiClient {
  constructor(
    readonly url: string,
    private readonly token: string | null,
    private readonly fetchFn: Fetch,
  ) {}

  get<T>(path: string): Promise<T> {
    return this.call("GET", path);
  }
  post<T>(path: string, body?: unknown): Promise<T> {
    return this.call("POST", path, body ?? {});
  }
  put<T>(path: string, body: unknown): Promise<T> {
    return this.call("PUT", path, body);
  }
  delete<T>(path: string): Promise<T> {
    return this.call("DELETE", path);
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token !== null) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    let text: string;
    try {
      res = await this.fetchFn(`${this.url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      text = await res.text();
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      throw new ApiError("UNREACHABLE", `Can't reach ${this.url}: ${cause?.code ?? cause?.message ?? (err as Error).message}.`, "Check the URL (`scaffold whoami` names the profile in use) and that the server is running.");
    }
    let json: unknown;
    try {
      json = text === "" ? null : JSON.parse(text);
    } catch {
      throw new ApiError("BAD_RESPONSE", `${this.url} didn't answer ${method} ${path} with JSON (HTTP ${res.status}).`, "Check that the URL is the scaffold server's, e.g. https://scaffold.example.com, without a path.");
    }
    if (!res.ok) {
      const e = (json ?? {}) as { error?: unknown; message?: unknown; hint?: unknown };
      throw new ApiError(typeof e.error === "string" ? e.error : `HTTP_${res.status}`, typeof e.message === "string" ? e.message : `${method} ${path} failed with HTTP ${res.status}.`, typeof e.hint === "string" ? e.hint : undefined, res.status);
    }
    return json as T;
  }
}

/** A path segment, escaped. */
export const seg = (s: string) => encodeURIComponent(s);
