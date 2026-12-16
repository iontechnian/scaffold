import { chunk, invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { readablePrLink, stablePrLink } from "./pull-request-view.js";
import type { GitHubPullRequestsTable } from "./pull-request.table.js";

const ID = /^ghp_[0-9a-z]+$/;
/** `owner/repo/42`, as GitHub spells the repo (matched in any case). */
const NAMED = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/(\d{1,10})$/;
const MAX_NUMBER = 2_147_483_647;

/**
 * `github-pr://owner/repo/42` and `github-pr://ghp_...` (docs/suite/github.md §5, decisions.md D68):
 * the readable form names the repo and number, the stable form the cached PR's id (D27). Resolved
 * from the cache only, one query per batch, so a PR scaffold hasn't seen is missing (NOT_FOUND where
 * a link must exist), and the hint says to link it or use its https:// URL. `describe` titles it
 * `#42 <title>`, with "(merged)" or "(closed)" when it is; it has no `parent`, since a PR may
 * belong to several tasks. Registered on `githubModule.links`.
 */
export class PullRequestLinkResolver implements LinkResolver {
  readonly schemes = ["github-pr"] as const;
  /** A PR scaffold hasn't cached is missing (D68 (1)). */
  readonly missingHint = "scaffold knows a pull request once it is linked to a task or synced: link it first (link_pull_request), or use its https:// URL, which is always accepted.";

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    if (link.scheme !== "github-pr" || link.fragment !== null || !(ID.test(link.target) || NAMED.test(link.target))) {
      throw invalid(
        `"${uri}" is not a pull request link.`,
        'Use github-pr://owner/repo/<number> (e.g. "github-pr://acme/web/42") for a PR scaffold knows (linked to a task, or synced), or github-pr://<id>; for any other PR, link it with link_pull_request or use its https:// URL.',
      );
    }
    return link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    // A named link binds three parameters: 250 a query stays under every dialect's limit.
    for (const part of chunk([...links], 250)) {
      const ids = part.filter((l) => ID.test(l.target)).map((l) => l.target);
      const named = part.flatMap((l) => {
        const m = NAMED.exec(l.target);
        const number = m ? Number(m[3]) : 0;
        return m && number >= 1 && number <= MAX_NUMBER ? [{ owner: m[1]!.toLowerCase(), name: m[2]!.toLowerCase(), number }] : [];
      });
      if (!ids.length && !named.length) continue;
      const rows = await db
        .selectFrom("github_pull_requests")
        .selectAll()
        .where((eb) =>
          eb.or([
            ...(ids.length ? [eb("id", "in", ids)] : []),
            ...named.map((n) => eb.and([eb(eb.fn("lower", ["owner"]), "=", n.owner), eb(eb.fn("lower", ["name"]), "=", n.name), eb("number", "=", n.number)])),
          ]),
        )
        // A name GitHub gave a newer repository after the first was deleted: the latest seen wins.
        .orderBy("synced_at")
        .execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const byName = new Map(rows.map((r) => [`${r.owner.toLowerCase()}/${r.name.toLowerCase()}/${r.number}`, r]));
      for (const link of part) {
        const row = byId.get(link.target) ?? byName.get(link.target.toLowerCase());
        if (row) out.set(link.uri, target(row));
      }
    }
    return out;
  }
}

function target(row: GitHubPullRequestsTable): LinkTarget {
  const state = row.state === "open" ? "" : ` (${row.state})`;
  return { kind: "pull_request", title: `#${row.number} ${row.title}${state}`, stable: stablePrLink(row.id), readable: readablePrLink(row) };
}
