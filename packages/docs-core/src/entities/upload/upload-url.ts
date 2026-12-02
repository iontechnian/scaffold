import { envName, invalid, readEnv } from "@scaffold/platform-core";

/** How long an upload URL works (docs/suite/docs.md §4). */
export const UPLOAD_TTL_MINUTES = 15;

/** An upload's URL path, relative to the server's base URL. */
export const uploadPath = (id: string, secret: string) => `/api/uploads/${id}?t=${secret}`;

/**
 * The base URL agents reach the server at, for upload URLs: `SCAFFOLD_PUBLIC_URL` when set (behind
 * a proxy, or for a stdio server next to an HTTP one), otherwise the origin of the request that asked
 * (`http://host:port` as the client called it). Either is rebuilt from its parsed parts (origin plus
 * path), so nothing but a URL ends up in the command. VALIDATION when neither is known, or the
 * variable isn't an http(s) URL or carries a query, fragment or credentials.
 */
export function publicBaseUrl(requestOrigin: string | null, env: NodeJS.ProcessEnv = process.env): string {
  const configured = readEnv("PUBLIC_URL", env)?.trim();
  const name = envName("PUBLIC_URL", env);
  const fix = `Set ${name} to the address agents reach the server at, an http(s) URL with at most a path, e.g. "https://scaffold.example.com" or "https://example.com/scaffold", then restart.`;
  if (configured) {
    const url = parseHttpUrl(configured);
    if (!url) throw invalid(`${name} is "${configured}", not an http(s) URL.`, fix);
    if (url.search || url.hash || url.username || url.password) throw invalid(`${name} is "${configured}": a query, fragment or credentials would break the upload URLs.`, fix);
    return url.origin + url.pathname.replace(/\/+$/, "");
  }
  if (requestOrigin) {
    const url = parseHttpUrl(requestOrigin);
    if (!url) throw invalid(`The request's address "${requestOrigin}" isn't an http(s) URL.`, `Reach the server at its http(s) address, or have its admin set ${name}.`);
    return url.origin;
  }
  throw invalid(
    `The server doesn't know the address to put in upload URLs: ${name} isn't set and this connection isn't over HTTP.`,
    `Use upload_file to store a file on this machine by its path, or set ${name} to the HTTP server's address (e.g. "http://127.0.0.1:4317").`,
  );
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** `s` quoted for a POSIX shell when it needs it (single quotes, so nothing inside is expanded). */
export function shellQuote(s: string): string {
  return /^[A-Za-z0-9._\/+=,:@-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * The curl command that uploads `filename` (from the current directory) to `url`, for a POSIX shell
 * (bash, sh, zsh; on Windows, Git Bash or WSL). The filename and URL are single-quoted when needed, and a
 * name starting with "-" is written "./-..." so `@-` can't mean stdin. `--fail-with-body` makes
 * curl exit non-zero on an error and still print the server's JSON, whose hint says what to do.
 */
export function uploadCommand(filename: string, mediaType: string, url: string): string {
  const file = filename.startsWith("-") ? `./${filename}` : filename;
  return `curl -sS --fail-with-body -X PUT --data-binary @${shellQuote(file)} -H ${shellQuote(`Content-Type: ${mediaType}`)} ${shellQuote(url)}`;
}
