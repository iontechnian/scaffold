import type { Migration } from "kysely/migration";
import { m0001_github } from "./0001_github.js";
import { m0002_space_repos } from "./0002_space_repos.js";
import { m0003_pull_requests } from "./0003_pull_requests.js";
import { m0004_repo_sync } from "./0004_repo_sync.js";
import { m0005_acted_state } from "./0005_acted_state.js";

/**
 * GitHub's migrations, keyed by the name the database records, each prefixed `github/`
 * (platform.md §4). They run after every earlier module's (decisions.md D25), so they may rely on
 * the platform's tables but not on Tasker's. Add `NNNN_name.ts` next to this file and register it
 * here as `"github/NNNN_name"` (the first is GH-3's `github/0001_github`); never edit a merged migration.
 *
 * Each migration runs inside its pass's transaction (decisions.md D29): it can't call `db.transaction()`.
 */
export const migrations: Record<string, Migration> = {
  "github/0001_github": m0001_github,
  "github/0002_space_repos": m0002_space_repos,
  "github/0003_pull_requests": m0003_pull_requests,
  "github/0004_repo_sync": m0004_repo_sync,
  "github/0005_acted_state": m0005_acted_state,
};
