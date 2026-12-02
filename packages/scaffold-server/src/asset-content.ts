import type { ByteRange, ReadyAsset } from "@scaffold/docs-core";

/**
 * How `GET /api/assets/:id/content` answers (docs/suite/docs.md §6): the stored media type, the
 * hash as a strong ETag, long private cache headers (content never changes under an asset id) and
 * byte ranges, so video can seek. Kept apart from the route so the HTTP rules are in one place.
 */

/** One year: an asset's bytes never change, so a cached copy never goes stale. */
const CACHE = "private, max-age=31536000, immutable";
/** SVG can carry script; this stops it running even when the file is opened directly. */
export const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

export const etagOf = (sha256: string) => `"${sha256}"`;

/** True when `If-None-Match` lists this ETag (or `*`), so the client's copy is current: answer 304. */
export function notModified(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(",").some((t) => {
    const tag = t.trim().replace(/^W\//, "");
    return tag === "*" || tag === etag;
  });
}

/**
 * A `Range` header against a size, as RFC 9110 has it: one range `bytes=a-b`, `bytes=a-` or
 * `bytes=-n` (the last n bytes), its end clamped to the last byte. null means serve the whole file
 * (no header, a malformed one, several ranges, or an `If-Range` that no longer matches);
 * "unsatisfiable" means answer 416.
 */
export function requestedRange(range: string | undefined, ifRange: string | undefined, etag: string, size: number): ByteRange | "unsatisfiable" | null {
  if (!range || (ifRange !== undefined && ifRange.trim() !== etag)) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (suffix === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(m[1]);
  if (start >= size) return "unsatisfiable";
  const end = m[2] === "" ? size - 1 : Number(m[2]);
  if (end < start) return null; // malformed: ignored, like any other bad Range
  return { start, end: Math.min(end, size - 1) };
}

/**
 * The headers every content response carries. An SVG is sent with a restrictive CSP, and as a
 * download unless the browser is loading it as an image (`Sec-Fetch-Dest: image`, an `<img>`),
 * where it can't run script anyway.
 */
export function contentHeaders(asset: ReadyAsset, fetchDest: string | undefined): Record<string, string> {
  const svg = asset.media_type === "image/svg+xml";
  const text = ["text/plain", "text/markdown", "application/json"].includes(asset.media_type);
  const disposition = svg && fetchDest !== "image" ? "attachment" : "inline";
  return {
    "content-type": text ? `${asset.media_type}; charset=utf-8` : asset.media_type,
    etag: etagOf(asset.sha256),
    "cache-control": CACHE,
    "accept-ranges": "bytes",
    "x-content-type-options": "nosniff",
    "content-disposition": `${disposition}; ${filenameParams(asset.filename)}`,
    ...(svg ? { "content-security-policy": SVG_CSP, vary: "Sec-Fetch-Dest" } : {}),
  };
}

/** `filename="..."` (ASCII fallback) and `filename*=UTF-8''...` (RFC 6266). */
function filenameParams(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
