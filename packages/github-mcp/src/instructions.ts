/**
 * GitHub's section of the server instructions, read after Diagram's (docs/suite/github.md §9). One
 * document, edited as a whole: how pull requests come to be linked to tasks, where to see them and
 * when to link one by hand.
 */
export const GITHUB_INSTRUCTIONS = `Pull requests: a space can be connected to a GitHub repository (get_overview and space://KEY show it as \`github\`). When the server syncs that repository, its pull requests link themselves to the tasks of the spaces connected to it whose ref the PR names in one of three places: the branch name (\`<REF>-<slug>\`, e.g. WEB-12-login-form), the title (e.g. "WEB-12: Login form"), or the description, after \`Task:\` (or Tasks:, Closes, Fixes, Resolves), e.g. "Task: WEB-12". Other mentions of a ref in the description don't link, so you can refer to related tasks freely there. So name your branch after the task and put the ref in the PR title.

get_task shows a task's linked pull requests under \`pull_requests\` (state, draft, review decision, checks, branch, and \`linked\`: auto or manual); task summaries carry a short \`pr_summary\`. A PR is linked as github-pr://owner/repo/42, which you can use in comments, evidence and diagrams.

link_pull_request links a PR of the space's repo (its number, "owner/repo#42", its URL or its github-pr:// link) to a task right away: use it for a PR whose text doesn't name the task, or when get_task doesn't list your new PR yet (the next sync may not have run). unlink_pull_request takes a wrong link off (an auto link stays off until someone links it again). Once get_task lists the PR, you don't need to store its URL in the task's metadata (\`metadata.pr\`, which still works).`;
