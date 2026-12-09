/**
 * GitHub's section of the server instructions, read after Diagram's (docs/suite/github.md §9). One
 * document, edited as a whole: how pull requests come to be linked to tasks, where to see them and
 * when to link one by hand.
 */
export const GITHUB_INSTRUCTIONS = `Pull requests: a space can be connected to a GitHub repository (get_overview and space://KEY show it as \`github\`). Its pull requests link themselves to the space's tasks when the PR names a task's ref in one of three places: the branch name starts with it (\`<REF>-<slug>\`, e.g. WEB-12-login-form), the title contains it (e.g. "WEB-12: Login form"), or the description lists it after \`Task:\` (or Tasks:, Closes, Fixes, Resolves), e.g. "Task: WEB-12". Other mentions of a ref in the description don't link, so you can refer to related tasks freely there. So name your branch after the task, or put the ref in the PR title, and the PR links itself; you don't need to record it.

get_task shows a task's linked pull requests under \`pull_requests\` (state, draft, review decision, checks, branch, and \`linked\`: auto or manual); task summaries carry a short \`pr_summary\`. A PR is linked as github-pr://owner/repo/42, which you can use in comments, evidence and diagrams.

Link by hand only what the text doesn't name: link_pull_request links a PR of the space's repo (its number, "owner/repo#42" or its URL) to a task, and unlink_pull_request takes a wrong link off (an auto link stays off until someone links it again). Storing the PR's URL in a task's metadata (\`metadata.pr\`) still works but is no longer needed.`;
