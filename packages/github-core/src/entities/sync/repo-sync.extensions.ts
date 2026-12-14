import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { SpaceRepoRepository } from "../space-repo/space-repo.repository.js";
import { RepoSyncRepository } from "./repo-sync.repository.js";

/**
 * When a space with a repo is unarchived, its repo's next sync pass lists the open PRs again
 * (GH-19): while the space was archived its key matched no refs (decisions.md D65), and the
 * incremental walk only reads PRs updated since the cursor, so older open PRs naming its tasks
 * would otherwise link only when they next change on GitHub. Matches Tasker's `SpaceUnarchiveHook`
 * structurally (github-core doesn't import tasker-core, D62); the server passes it in as
 * `TaskerNeeds.spaceUnarchiveHooks`, and it runs in the unarchive's transaction. Stateless.
 */
export class RelistOnUnarchive {
  private readonly spaceRepos = new SpaceRepoRepository();
  private readonly rows = new RepoSyncRepository();

  async unarchived(db: PlatformDb<any>, space: { id: string }): Promise<void> {
    const repo = await this.spaceRepos.get(db as Db, space.id);
    if (repo) await this.rows.requestRelist(db as Db, repo.repo_id);
  }
}
