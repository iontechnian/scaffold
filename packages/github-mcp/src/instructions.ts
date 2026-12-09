/**
 * GitHub's section of the server instructions, read after Diagram's (docs/suite/github.md §9). One
 * document, edited as a whole: how pull requests come to be linked to tasks, where to see them and
 * when to link one by hand.
 */
export const GITHUB_INSTRUCTIONS = `Pull requests: a space can be connected to a GitHub repository (get_overview and space://KEY show it as \`github\`). A pull request of that repository is linked to a task of a space connected to it when the PR names the task's ref in one of three places: the branch name (\`<REF>-<slug>\`, e.g. WEB-12-login-form), the title (e.g. "WEB-12: Login form"), or the description, after \`Task:\` (or Tasks:, Closes, Fixes, Resolves), e.g. "Task: WEB-12". Other mentions of a ref in the description don't link, so you can refer to related tasks freely there; use those keywords only for the tasks the PR is for. Those links are made when the server reads the PR from GitHub, which may not have happened yet, so after you open a PR, call link_pull_request for it unless get_task already lists it under \`pull_requests\`.

get_task shows a task's linked pull requests under \`pull_requests\` (state, draft, review decision, checks, branch, and \`linked\`: auto or manual); task summaries carry a short \`pr_summary\`. A PR is linked as github-pr://owner/repo/42, which you can use in comments, evidence and diagrams.

link_pull_request links a PR of the space's repo (its number, "owner/repo#42", its URL or its github-pr:// link) to a task right away, fetching it from GitHub; use it too for a PR whose text doesn't name the task. unlink_pull_request takes a wrong link off (an auto link stays off until someone links it again). In a space with a repo, a PR that get_task lists doesn't need storing in the task's metadata as well (\`metadata.pr\` still works, and is how to record a PR in a space without one).`;
