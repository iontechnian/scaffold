import { asPlatformDb, splitLink, type LinkDescription, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { AssetPort } from "./asset.port.js";
import type { EvidenceDTO, EvidenceLineDTO } from "./evidence.dto.js";
import { assetLinksOf, describeSections, linkUrlsOf, sectionDto } from "./evidence-sections.js";
import type { EvidenceStatus } from "./evidence-status.js";
import type { EvidenceRepository } from "./evidence.repository.js";
import type { EvidenceTable } from "./evidence.table.js";

/**
 * Turns evidence rows into what callers see: records in full (sections with each asset's current
 * status from the `AssetPort`, links in their readable form with their titles) and one-line history.
 * Reads in batches: one sections query, one `AssetPort.describe`, one link registry `describe`.
 */
export class EvidenceViews {
  constructor(
    private readonly evidence: EvidenceRepository,
    private readonly links: LinkRegistry,
    private readonly assets: AssetPort | undefined,
  ) {}

  /** Records in full. `all` is every record on the task (to find what superseded each one); defaults to `rows`. */
  async full(db: Db, taskRef: string, rows: readonly EvidenceTable[], all: readonly EvidenceTable[] = rows): Promise<EvidenceDTO[]> {
    if (!rows.length) return [];
    const sections = await this.evidence.sections(db, rows.map((r) => r.id));
    const bodies = [...sections.values()].flat().map((s) => ({ kind: s.kind, ...(JSON.parse(s.body) as Record<string, unknown>) }));
    const assetLinks = assetLinksOf(bodies);
    const assets = this.assets && assetLinks.length ? await this.assets.describe(asPlatformDb(db), assetLinks) : null;
    const links = await this.describeLinks(db, linkUrlsOf(bodies));
    return rows.map((r) => ({
      id: r.id,
      task_ref: taskRef,
      title: r.title,
      summary: r.summary,
      status: r.status as EvidenceStatus,
      supersedes: r.supersedes_id,
      superseded_by: supersededBy(r, all),
      withdrawn_reason: r.withdrawn_reason,
      withdrawn_by: r.withdrawn_by,
      withdrawn_at: r.withdrawn_at,
      sections: sections.get(r.id)!.map((s) => sectionDto(s, assets, links)),
      created_by: r.created_by,
      created_at: r.created_at,
      updated_at: r.updated_at,
      version: r.version,
    }));
  }

  /** Superseded and withdrawn records as one line each. */
  async lines(db: Db, rows: readonly EvidenceTable[], all: readonly EvidenceTable[] = rows): Promise<EvidenceLineDTO[]> {
    if (!rows.length) return [];
    const sections = await this.evidence.sections(db, rows.map((r) => r.id));
    return rows.map((r) => {
      const what = describeSections(sections.get(r.id)!.map((s) => ({ kind: s.kind, ...(JSON.parse(s.body) as Record<string, unknown>) })));
      const why = r.status === "withdrawn" ? `withdrawn: ${r.withdrawn_reason ?? ""}` : `superseded by ${supersededBy(r, all) ?? "a newer record"}`;
      return { id: r.id, title: r.title, status: r.status as EvidenceStatus, line: `${r.title} (${what || "no sections"}), ${why}`, created_by: r.created_by, created_at: r.created_at };
    });
  }

  /** Stored link urls described through the registry; links whose scheme is no longer loaded are left out. */
  private async describeLinks(db: Db, urls: string[]): Promise<Map<string, LinkDescription>> {
    const known = new Set(this.links.schemes());
    const usable = urls.filter((u) => {
      try {
        return known.has(splitLink(u).scheme);
      } catch {
        return false;
      }
    });
    return usable.length ? this.links.describe(usable, db) : new Map();
  }
}

function supersededBy(row: EvidenceTable, all: readonly EvidenceTable[]): string | null {
  if (row.status !== "superseded") return null;
  return all.find((o) => o.supersedes_id === row.id)?.id ?? null;
}
