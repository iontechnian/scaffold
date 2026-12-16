import { z } from "zod";

const task = z.string().trim().min(1).max(200).describe('The task: its ref (e.g. "WEB-12") or task:// link.');

/** Linking a PR to a task by hand (github.md §5; MCP `link_pull_request` in GH-6, the task drawer in GH-12). */
export const linkPullRequestShape = {
  task,
  pull_request: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('The pull request: its number in the task\'s space repo (e.g. 42), "owner/repo#42", its GitHub URL (e.g. "https://github.com/acme/web/pull/42") or its github-pr:// link. It must be in the space\'s repo; it is fetched from GitHub once.'),
};
export type LinkPullRequestInput = z.infer<z.ZodObject<typeof linkPullRequestShape>>;

/** Unlinking a PR from a task (github.md §5): sync won't link it again until it is linked by hand. */
export const unlinkPullRequestShape = {
  task,
  pull_request: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('The linked pull request: its number (e.g. 42), "owner/repo#42", its GitHub URL or its github-pr:// link, as get_task\'s pull_requests lists it.'),
};
export type UnlinkPullRequestInput = z.infer<z.ZodObject<typeof unlinkPullRequestShape>>;
