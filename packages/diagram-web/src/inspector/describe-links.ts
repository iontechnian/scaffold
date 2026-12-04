import type { DiagramEnv, LinkInfo } from "../env.js";

/**
 * Titles for a node's or edge's links. One request for all of them; if that fails (one link the
 * server can't read, an unknown scheme), each link is asked on its own, so one bad link doesn't
 * leave the others untitled. A link still without an answer is shown as its URI.
 */
export async function describeLinks(links: DiagramEnv["links"], uris: readonly string[]): Promise<Record<string, LinkInfo>> {
  if (!uris.length) return {};
  try {
    return await links.describe(uris);
  } catch {
    const each = await Promise.allSettled(uris.map((u) => links.describe([u])));
    return Object.assign({}, ...each.map((r) => (r.status === "fulfilled" ? r.value : {})));
  }
}
