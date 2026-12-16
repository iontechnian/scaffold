import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { repoUrl } from "./repo-name.js";
import { SpaceRepoRepository } from "./space-repo.repository.js";

/**
 * Adds a space's repo to Tasker's SpaceDTO as `github: { repo, url }` (docs/suite/github.md §4), so
 * get_overview, `space://KEY` and the web show it; nothing when the space has none, so other spaces
 * look as before. Matches Tasker's `SpaceDtoPart` structurally, like Docs' enrichers (decisions.md
 * D38): github-core doesn't import tasker-core, and the server passes it in as
 * `TaskerNeeds.spaceParts`. Stateless, so one instance serves every scope.
 */
export class SpaceRepoPart {
  private readonly rows = new SpaceRepoRepository();

  async part(db: PlatformDb<any>, space: { id: string }): Promise<{ github?: { repo: string; url: string } }> {
    const row = await this.rows.get(db as Db, space.id);
    return row ? { github: { repo: `${row.owner}/${row.name}`, url: repoUrl(row.owner, row.name) } } : {};
  }
}
