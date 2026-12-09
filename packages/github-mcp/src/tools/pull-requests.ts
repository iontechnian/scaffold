import { linkPullRequestShape, unlinkPullRequestShape } from "@scaffold/github-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

/**
 * Linking pull requests to tasks by hand (docs/suite/github.md §5, §9). Most PRs link themselves
 * through their branch, title or body, so these are for the ones the text doesn't name, and for
 * taking back a wrong auto link. Neither reads nor sets the GitHub token or a space's repo.
 */
export function registerPullRequestTools({ server, run }: McpContext) {
  server.registerTool(
    "link_pull_request",
    {
      title: "Link a pull request to a task",
      description:
        "Link a GitHub pull request to a task by hand, right after opening it unless get_task already lists it under pull_requests, and for a PR whose branch, title and body don't name the task. The PR must be in the repository of the task's space; give its number, \"owner/repo#42\", its URL or its github-pr:// link. It is fetched from GitHub once, so get_task's pull_requests shows it current. A link made here is kept until unlink_pull_request; linking an auto-linked PR makes the link manual. Returns the task's ref and the linked PR.",
      inputSchema: { ...linkPullRequestShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.pullRequests.link(a)),
  );

  server.registerTool(
    "unlink_pull_request",
    {
      title: "Unlink a pull request from a task",
      description:
        "Take a pull request off a task, e.g. one linked automatically because its title mentions the wrong ref. Sync won't link it to this task again on its own; link_pull_request links it again. Give the PR as get_task's pull_requests lists it (number, \"owner/repo#42\", URL or github-pr:// link). Returns the task's ref and the PR it no longer lists.",
      inputSchema: { ...unlinkPullRequestShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.pullRequests.unlink(a)),
  );
}
