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

  /**
   * Locks a space's repo row for the rest of the caller's transaction, if the space still has this
   * repo (GitHub's id): a no-op UPDATE, so it is dialect-neutral (no FOR UPDATE). True when a row
   * matched. On Postgres a concurrent clear or set waits for the caller to commit, and one that
   * committed first makes the WHERE match nothing; SQLite already runs one writer at a time (GH-16).
   * Manual links in one space therefore run one after another on Postgres, which is fine for a rare,
   * hand-made action.
   */
  async lock(db: Db, spaceId: string, repoId: string): Promise<boolean> {
    const res = await db
      .updateTable("github_space_repos")
      .set((eb) => ({ repo_id: eb.ref("repo_id") }))
      .where("space_id", "=", spaceId)
      .where("repo_id", "=", repoId)
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  /**
   * Locks the repo rows of every space that has this repo (GitHub's id), one by one in space id
   * order, so two writes on one repo take them in the same order and can't deadlock (GH-17). Returns
   * the spaces whose row it locked, in that order: a space whose repo was cleared or changed by a
   * write that committed first is left out, and no clear or change of a returned one can commit
   * before the caller does. A space set to the repo after the read isn't locked or returned.
   */
  async lockSpacesOfRepo(db: Db, repoId: string): Promise<string[]> {
    const locked: string[] = [];
    for (const spaceId of await this.spacesOfRepo(db, repoId)) {
      if (await this.lock(db, spaceId, repoId)) locked.push(spaceId);
    }
    return locked;
  }

  /** Deletes a space's repo; true when there was one. */
  async delete(db: Db, spaceId: string): Promise<boolean> {
    const res = await db.deleteFrom("github_space_repos").where("space_id", "=", spaceId).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }
}
