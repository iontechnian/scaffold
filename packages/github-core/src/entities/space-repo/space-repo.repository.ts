import type { Db } from "../../shared/db.js";
import type { GitHubSpaceReposTable } from "./space-repo.table.js";

/** Space repo rows. Stateless; every method takes the executor. */
export class SpaceRepoRepository {
  get(db: Db, spaceId: string): Promise<GitHubSpaceReposTable | undefined> {
    return db.selectFrom("github_space_repos").selectAll().where("space_id", "=", spaceId).executeTakeFirst();
  }

  /** The spaces that have this repo (GitHub's id), archived ones included: several may share one (D64). */
  async spacesOfRepo(db: Db, repoId: string): Promise<string[]> {
    const rows = await db.selectFrom("github_space_repos").select("space_id").where("repo_id", "=", repoId).orderBy("space_id").execute();
    return rows.map((r) => r.space_id);
  }

  /** Every space's repo, archived spaces included (sync keeps the live ones). */
  all(db: Db): Promise<GitHubSpaceReposTable[]> {
    return db.selectFrom("github_space_repos").selectAll().orderBy("space_id").execute();
  }

  /** Stores a space's repo, replacing an earlier one (an insert or update on the space id, both dialects). */
  async put(db: Db, row: GitHubSpaceReposTable): Promise<void> {
    const { space_id: _id, ...rest } = row;
    await db
      .insertInto("github_space_repos")
      .values(row)
      .onConflict((oc) => oc.column("space_id").doUpdateSet(rest))
      .execute();
  }

  /** Deletes a space's repo; true when there was one. */
  async delete(db: Db, spaceId: string): Promise<boolean> {
    const res = await db.deleteFrom("github_space_repos").where("space_id", "=", spaceId).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }
}
