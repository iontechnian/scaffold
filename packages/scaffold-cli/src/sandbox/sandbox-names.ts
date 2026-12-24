import { ApiError } from "../api/api-error.js";

/** A definition's name (D83: lowercase letters, digits and hyphens), checked before it names files and containers. */
export function checkSandboxName(raw: string): string {
  const name = raw.trim();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,62})$/.test(name)) throw new ApiError("VALIDATION", `"${raw}" isn't a sandbox definition name.`, "Names are lowercase letters, digits and hyphens; `scaffold sandbox list` shows them.");
  return name;
}

/** What Docker calls a sandbox's parts: all `scaffold-sandbox-<name>...`, so one host can run several. */
export function dockerNames(name: string) {
  const base = `scaffold-sandbox-${name}`;
  return {
    container: base,
    network: base,
    image: base,
    imageTag: (version: number) => `${base}:v${version}`,
    service: (kind: string) => `${base}-${kind}`,
    /** The volumes, each with where it is mounted: the clones, Claude Code's login, the runner's state (PR bodies, notes). */
    volumes: [
      { name: `${base}-workspace`, path: "/workspace" },
      { name: `${base}-claude`, path: "/home/node/.claude" },
      { name: `${base}-state`, path: "/home/node/.local/state" },
    ],
  };
}

/** The labels on everything the launcher makes, so `docker ps --filter label=scaffold.sandbox` finds them. */
export const LABEL = "scaffold.sandbox";
export const VERSION_LABEL = "scaffold.sandbox.version";
