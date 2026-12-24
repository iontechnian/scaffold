import { ApiError } from "../api/api-error.js";
import { readEnv } from "../env.js";
import { DEFAULT_PROFILE, loadConfig } from "./profile-store.js";

/** The instance a command talks to, and where its URL and token came from (for `whoami`). */
export interface Target {
  url: string;
  token: string;
  /** The stored profile used, if any. */
  profile: string | null;
  urlFrom: string;
  tokenFrom: string;
}

/**
 * Picks the instance: the profile `--profile` names (else "default"), with `SCAFFOLD_URL` and
 * `SCAFFOLD_TOKEN` overriding its URL and token; both variables set need no profile at all. A
 * stored token is only ever sent to the stored URL: `SCAFFOLD_URL` naming another server is refused
 * unless `SCAFFOLD_TOKEN` is set as well.
 */
export async function resolveTarget(configFile: string, env: NodeJS.ProcessEnv, profileName?: string): Promise<Target> {
  const name = profileName ?? DEFAULT_PROFILE;
  const stored = (await loadConfig(configFile)).profiles[name];
  const envUrl = readEnv("URL", env)?.trim() || undefined;
  const envToken = readEnv("TOKEN", env)?.trim() || undefined;
  if (profileName !== undefined && !stored && !(envUrl && envToken)) {
    throw new ApiError("NOT_FOUND", `No profile "${name}" in ${configFile}.`, `Sign in with \`scaffold login <url> --profile ${name}\`.`);
  }
  const url = envUrl ? normalizeUrl(envUrl) : stored?.url;
  // A stored token goes only to the URL it was checked against at login: SCAFFOLD_URL pointing
  // elsewhere needs SCAFFOLD_TOKEN too, or the profile's token (often an admin's) would leak there.
  if (envUrl && !envToken && stored && url !== stored.url) {
    throw new ApiError(
      "VALIDATION",
      `SCAFFOLD_URL (${url}) isn't profile ${name}'s server (${stored.url}), so its token isn't sent there.`,
      `Set SCAFFOLD_TOKEN too, for that server, or unset SCAFFOLD_URL, or sign in to it with \`scaffold login ${url} --profile <name>\`.`,
    );
  }
  const token = envToken ?? stored?.token;
  if (!url || !token) {
    throw new ApiError("UNAUTHORIZED", "Not signed in to a scaffold server.", "Run `scaffold login <url>` and approve its token in the browser, or `scaffold login <url> --token` to paste one, or set SCAFFOLD_URL and SCAFFOLD_TOKEN.");
  }
  return {
    url,
    token,
    profile: stored ? name : null,
    urlFrom: envUrl ? "SCAFFOLD_URL" : `profile ${name}`,
    tokenFrom: envToken ? "SCAFFOLD_TOKEN" : `profile ${name}`,
  };
}

/** A server URL as stored: http(s), without a trailing slash. */
export function normalizeUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ApiError("VALIDATION", `"${raw}" isn't a URL.`, "Pass the server's address, e.g. `scaffold login https://scaffold.example.com` or http://127.0.0.1:4317.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError("VALIDATION", `"${raw}" isn't an http or https URL.`, "Pass the server's address, e.g. https://scaffold.example.com.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}
