import { chunk } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { GitHubPullRequestsTable } from "./pull-request.table.js";
import type { GitHubTaskPullRequestsTable } from "./task-pull-request.table.js";

/** A live link with its pull request: what a task's reads show. */
export interface LiveLinkRow {
  task_id: string;
  source: GitHubTaskPullRequestsTable["source"];
  pr: GitHubPullRequestsTable;
}

const PR_COLUMNS = [
  "p.id",
  "p.repo_id",
  "p.owner",
  "p.name",
  "p.number",
  "p.url",
  "p.title",
  "p.body_refs",
  "p.state",
  "p.draft",
  "p.head_branch",
  "p.base_branch",
  "p.author",
  "p.review_decision",
  "p.checks",
  "p.merged_at",
  "p.closed_at",
  "p.gh_updated_at",
  "p.synced_at",
] as const;

/** Cached pull requests and their links to tasks. Stateless; every method takes the executor. */
export class PullRequestRepository {
  byId(db: Db, id: string): Promise<GitHubPullRequestsTable | undefined> {
    return db.selectFrom("github_pull_requests").selectAll().where("id", "=", id).executeTakeFirst();
  }

  byRepoNumber(db: Db, repoId: string, number: number): Promise<GitHubPullRequestsTable | undefined> {
    return db.selectFrom("github_pull_requests").selectAll().where("repo_id", "=", repoId).where("number", "=", number).executeTakeFirst();
  }

  async insert(db: Db, row: GitHubPullRequestsTable): Promise<void> {
    await db.insertInto("github_pull_requests").values(row).execute();
  }

  async update(db: Db, row: GitHubPullRequestsTable): Promise<void> {
    const { id, ...rest } = row;
    await db.updateTable("github_pull_requests").set(rest).where("id", "=", id).execute();
  }

  /** Every link of a PR, removed ones included. */
  linksOfPr(db: Db, prId: string): Promise<GitHubTaskPullRequestsTable[]> {
    return db.selectFrom("github_task_pull_requests").selectAll().where("pull_request_id", "=", prId).execute();
  }

  link(db: Db, taskId: string, prId: string): Promise<GitHubTaskPullRequestsTable | undefined> {
    return db.selectFrom("github_task_pull_requests").selectAll().where("task_id", "=", taskId).where("pull_request_id", "=", prId).executeTakeFirst();
  }

  async insertLink(db: Db, row: GitHubTaskPullRequestsTable): Promise<void> {
    await db.insertInto("github_task_pull_requests").values(row).execute();
  }

  async updateLink(db: Db, taskId: string, prId: string, set: Partial<Omit<GitHubTaskPullRequestsTable, "task_id" | "pull_request_id">>): Promise<void> {
    await db.updateTable("github_task_pull_requests").set(set).where("task_id", "=", taskId).where("pull_request_id", "=", prId).execute();
  }

  /**
   * The live links of these tasks with their PRs, in one query, in PR number order: what
   * get_task and summaries read. Removed links are left out.
   */
  async liveForTasks(db: Db, taskIds: readonly string[]): Promise<LiveLinkRow[]> {
    const out: LiveLinkRow[] = [];
    // One query per 500 tasks (the parameter limit `chunk` keeps under), i.e. one for any real batch;
    // a task's links all come from the same query, so each task's stay in order.
    for (const part of chunk([...taskIds])) {
      const rows = await db
        .selectFrom("github_task_pull_requests as l")
        .innerJoin("github_pull_requests as p", "p.id", "l.pull_request_id")
        .select(["l.task_id", "l.source", ...PR_COLUMNS])
        .where("l.task_id", "in", part)
        .where("l.removed", "is", null)
        .orderBy("p.number")
        .orderBy("p.owner")
        .orderBy("p.name")
        .execute();
      for (const { task_id, source, ...pr } of rows) out.push({ task_id, source, pr });
    }
    return out;
  }
}
