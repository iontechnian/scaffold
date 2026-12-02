import { envName, invalid, readEnv } from "@scaffold/platform-core";

/** How long an upload URL works (docs/suite/docs.md §4). */
export const UPLOAD_TTL_MINUTES = 15;

/** An upload's URL path, relative to the server's base URL. */
export const uploadPath = (id: string, secret: string) => `/api/uploads/${id}?t=${secret}`;

/**
 * The base URL agents reach the server at, for upload URLs: `SCAFFOLD_PUBLIC_URL` when set (behind
 * a proxy, or for a stdio server next to an HTTP one), otherwise the origin of the request that asked
 * (`http://host:port` as the client called it). VALIDATION when neither is known or the variable
 * isn't an http(s) URL.
 */
export function publicBaseUrl(requestOrigin: string | null, env: NodeJS.ProcessEnv = process.env): string {
  const configured = readEnv("PUBLIC_URL", env)?.trim();
  const name = envName("PUBLIC_URL", env);
  if (configured) {
    let url: URL;
    try {
      url = new URL(configured);
    } catch {
      throw invalid(`${name} is "${configured}", not a URL.`, `Set ${name} to the address agents reach the server at, e.g. "https://scaffold.example.com", then restart.`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") throw invalid(`${name} is "${configured}", not an http(s) URL.`, `Set ${name} to an http:// or https:// address, then restart.`);
    return configured.replace(/\/+$/, "");
  }
  if (requestOrigin) return requestOrigin;
  throw invalid(
    `The server doesn't know the address to put in upload URLs: ${name} isn't set and this connection isn't over HTTP.`,
    `Use upload_file to store a file on this machine by its path, or set ${name} to the HTTP server's address (e.g. "http://127.0.0.1:4317").`,
  );
}

/** `name` quoted for a POSIX shell when it needs it. */
export function shellQuote(name: string): string {
  return /^[A-Za-z0-9._\/+=,:@-]+$/.test(name) ? name : `'${name.replace(/'/g, `'\\''`)}'`;
}

/**
 * The curl command that uploads `filename` (from the current directory) to `url`. `--fail-with-body`
 * makes curl exit non-zero on an error and still print the server's JSON, whose hint says what to do.
 */
export function uploadCommand(filename: string, mediaType: string, url: string): string {
  return `curl -sS --fail-with-body -X PUT --data-binary @${shellQuote(filename)} -H "Content-Type: ${mediaType}" "${url}"`;
}
