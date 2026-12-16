import { invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isRunnerId, isRunnerTarget, LIST_RUNNERS_HINT } from "./runner-ref.js";
import { RunnerRepository } from "./runner.repository.js";
import type { RunnersTable } from "./runner.table.js";

/**
 * `runner://<name>` (readable) and `runner://rnr_...` (stable): runners as links (decisions.md D6,
 * D27), so the activity entries logged under a runner keep one subject, and the web app (RUN-7) can
 * link to one. One query per batch. Registered on `runnerModule.links`.
 */
export class RunnerLinkResolver implements LinkResolver {
  readonly schemes = ["runner"] as const;
  readonly missingHint = LIST_RUNNERS_HINT;
  private readonly rows = new RunnerRepository();

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    if (link.scheme !== "runner" || link.fragment !== null || !isRunnerTarget(link.target)) {
      throw invalid(`"${uri}" is not a runner link.`, 'Use runner://<name> (e.g. "runner://sandbox-1") or runner://<id>.');
    }
    return link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const ids = links.filter((l) => isRunnerId(l.target)).map((l) => l.target);
    const names = links.filter((l) => !isRunnerId(l.target)).map((l) => l.target.toLowerCase());
    const rows = await this.rows.find(db, ids, names);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const byName = new Map(rows.map((r) => [r.name, r]));
    const out = new Map<string, LinkTarget>();
    for (const link of links) {
      const row = byId.get(link.target) ?? byName.get(link.target.toLowerCase());
      if (row) out.set(link.uri, target(row));
    }
    return out;
  }
}

function target(row: RunnersTable): LinkTarget {
  return { kind: "runner", title: row.name, stable: `runner://${row.id}`, readable: `runner://${row.name}` };
}
