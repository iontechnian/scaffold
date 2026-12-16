import { invalid, splitLink, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isSandboxId, isSandboxTarget, LIST_SANDBOXES_HINT } from "./sandbox-ref.js";
import { SandboxRepository } from "./sandbox.repository.js";
import type { SandboxDefinitionsTable } from "./sandbox.table.js";

/**
 * `sandbox://<name>` (readable) and `sandbox://sbx_...` (stable): sandbox definitions as links, so
 * the activity entries of a definition keep one subject. One query per batch. Registered on
 * `runnerModule.links`.
 */
export class SandboxLinkResolver implements LinkResolver {
  readonly schemes = ["sandbox"] as const;
  readonly missingHint = LIST_SANDBOXES_HINT;
  private readonly rows = new SandboxRepository();

  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    if (link.scheme !== "sandbox" || link.fragment !== null || !isSandboxTarget(link.target)) {
      throw invalid(`"${uri}" is not a sandbox link.`, 'Use sandbox://<name> (e.g. "sandbox://scaffold") or sandbox://<id>.');
    }
    return link;
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const ids = links.filter((l) => isSandboxId(l.target)).map((l) => l.target);
    const names = links.filter((l) => !isSandboxId(l.target)).map((l) => l.target.toLowerCase());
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

function target(row: SandboxDefinitionsTable): LinkTarget {
  return { kind: "sandbox", title: row.name, stable: `sandbox://${row.id}`, readable: `sandbox://${row.name}` };
}
