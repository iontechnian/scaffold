import type { RateLimit } from "./github-api.types.js";

/** REST's `x-ratelimit-*` headers as a `RateLimit`; null when the response has none. */
export function rateLimitFromHeaders(headers: Headers): RateLimit | null {
  const remaining = headers.get("x-ratelimit-remaining");
  if (remaining === null) return null;
  const num = (v: string | null) => (v === null || v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const reset = num(headers.get("x-ratelimit-reset"));
  return {
    limit: num(headers.get("x-ratelimit-limit")),
    remaining: num(remaining),
    reset_at: reset === null ? null : new Date(reset * 1000).toISOString(),
    resource: headers.get("x-ratelimit-resource"),
  };
}
