import type { LinkedPullRequestDTO, UnlinkedPullRequestDTO } from "@scaffold/github-core";
import { enc, req } from "./client";

export type { LinkedPullRequestDTO, UnlinkedPullRequestDTO };

/**
 * A task's pull requests (GH-12, docs/suite/github.md §5): the drawer reads them from the task itself
 * (`TaskDetail.pull_requests`); these link one by hand (a number in the space's repo, `owner/repo#42`,
 * a URL or a `github-pr://` link; fetched from GitHub once) and unlink one, which sync then leaves unlinked.
 */
export const pullRequestApi = {
  linkPullRequest: (task: string, pullRequest: string) => req<LinkedPullRequestDTO>("POST", `/api/tasks/${enc(task)}/pull-requests`, { pull_request: pullRequest }),
  unlinkPullRequest: (task: string, pullRequest: string) => req<UnlinkedPullRequestDTO>("DELETE", `/api/tasks/${enc(task)}/pull-requests?pull_request=${enc(pullRequest)}`),
};

/** What the drawer's Pull requests section calls, so stories can pass a stub (`components/github/PullRequests`). */
export type PullRequestClient = typeof pullRequestApi;
