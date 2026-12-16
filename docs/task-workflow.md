# Working on a task

How an agent turns one Tasker task into a pull request. Each task is built on its own branch in its own git worktree, so the main checkout stays on `main` and is never disturbed. The person may be running the web UI or MCP server from it, or have uncommitted work there.

Facts this relies on (also in `CLAUDE.md`):

- **Tracker:** Tasker itself, used through the `scaffold` MCP server's tools. Project work lives in the `TASKER` space.
- **Repo:** GitHub `iontechnian/scaffold` (private). The base branch is `main`.
- **Branch name:** `<REF>-<slug>`. The slug is the task title in lowercase, with words joined by hyphens and cut to about 40 characters. Example: `TASKER-15-folders-between-space-and-list`. Put the ref first in the PR title too, e.g. `TASKER-15: Folders between Space and List`.
- **Pull requests and tasks:** in a space with a GitHub repo, a PR is linked to the task when its branch name or title contains the ref, or its body lists the ref after `Task:`, `Tasks:`, `Closes`, `Fixes` or `Resolves` (docs/suite/github.md §5); other mentions in the body don't link, so use those keywords only for this task. The link is made when the server reads the PR from GitHub, which may not have happened yet, so the handover step below checks it.
- **Worktree:** `.worktrees/<REF>` at the repo root, e.g. `.worktrees/TASKER-15`. It is git-ignored. The worktree's own copy of the root `CLAUDE.md` is not loaded (`claudeMdExcludes` in `.claude/settings.json`), because the main checkout's is already in context and a second copy would cost every turn; its packages' `CLAUDE.md` files load as usual. If your task changes the root `CLAUDE.md`, read the worktree's copy with `git diff`.

Work on exactly one task. Once the worktree exists, run every command and make every file edit inside it, never in the main checkout.

## 1. Get the task and work out the kind of build

- Read it with `get_task`: description, "Done when" line, comments, parent and dependencies.
- If it is blocked, cancelled or done, or its description is too thin to build from, stop and report back. Don't guess at scope. A thin task needs fleshing out with the person first.
- `git fetch origin`, then `gh pr list --head <branch> --state all`:
  - **No PR:** a **first build**. If the branch already exists locally or on the remote, an earlier run stopped part-way. Stop and report rather than reusing or deleting it.
  - **Open PR:** a **follow-up build**. Act on the feedback since your last `result` comment. That means comments on the task, `gh pr view <branch> --comments`, and inline review comments from `gh api repos/{owner}/{repo}/pulls/<number>/comments`. If there's nothing new, stop and say so.
  - **Merged or closed PR:** stop and report. A finished branch doesn't get another build.

## 2. Create the worktree and claim the task

- If `.worktrees/<REF>` already exists, an earlier run didn't clean up. Stop and report rather than reusing or deleting it.
- **First build:** `git worktree add -b <branch> .worktrees/<REF> origin/main`
- **Follow-up build:** recreate the worktree from the PR branch as it is on the remote, since someone may have pushed to it.
  - If there is no local branch: `git worktree add -b <branch> .worktrees/<REF> origin/<branch>`
  - If a local branch exists and the remote contains all its commits: `git branch -f <branch> origin/<branch>`, then `git worktree add .worktrees/<REF> <branch>`
  - If the local branch has commits the remote doesn't, or the PR conflicts with `main`, stop and report. Don't discard commits, rebase or force-push.
- Install and build inside the worktree: `npm ci --ignore-scripts`, then `npm run build`. Use `--ignore-scripts` because `better-sqlite3` ships a prebuilt binary, but npm still tries to compile it with node-gyp, which fails on this machine. Because the worktree sits inside the main checkout, Node can quietly fall back to the main checkout's `node_modules` if the worktree's install is missing or broken. If anything behaves oddly, check that the install finished.
- `claim_task` the task, then `update_task` with `metadata: { branch, worktree }`.

## 3. Build it

- Follow the task's description and "Done when" line, plus the design rules in `CLAUDE.md`. On a follow-up build, address each piece of feedback and nothing else.
- Keep the scope to the task. File follow-ups you notice as new tasks with `create_tasks` instead of folding them in.
- Log meaningful progress on the task (`add_comment`, kind `progress`), and log choices with more than one reasonable answer as kind `decision`.
- Never point anything at the real database (`~/.scaffold/tasker/tasker.db`). Tests use in-memory SQLite. Smoke tests and manual runs use a scratch file such as `SCAFFOLD_DATABASE_URL=sqlite:<scratchpad>/x.db`.
- The `scaffold` MCP server this session talks to runs from the **main checkout's** build, so it doesn't include your changes. To try them, run the worktree's own build: the smoke test, or `node packages/scaffold-server/dist/index.js` on a scratch database and a spare `SCAFFOLD_PORT`.
- Commit in small, logical steps with clear messages that start with the ref, e.g. `TASKER-15: add folders table`.
- Before pushing, from the worktree: `npm run build`, `npm test`, and the MCP smoke test. If storage or queries changed, also run the Postgres suite (`compose.test.yaml`). If the UI changed, follow the Storybook steps in `packages/scaffold-web/CLAUDE.md`: stories for what you changed, the story tests passing (`npx storybook tools test run --changed` from `packages/storybook`), and a screenshot of the changed stories as evidence. To take one, with the worktree's Storybook running (`npm run storybook -w @scaffold/storybook`; it prints its port, 6006 unless that is taken): `npx playwright screenshot --wait-for-timeout 3000 --color-scheme dark --viewport-size "1300,700" "http://localhost:<port>/iframe.html?id=<story id>&viewMode=story" <file>.png`, then `upload_file` and `add_evidence`. Story ids come from `npx storybook tools stories changed`.
- **First build: review your own diff before pushing.** Once it's committed and the checks pass, run `/code-review medium <branch>` (the Skill tool, skill `code-review`) on the branch against `origin/main`. Fix what's real, rerun the checks, and list what you declined, with why, under "Review before PR" in the PR body. Fixing findings now, while you still have the context, is much cheaper than a follow-up build. It doesn't replace the person's review, or the coordinator's in the build loop.
- If the task turns out bigger or different than described, commit what's sound, push, and stop and report instead of widening the scope.

## 4. Push, open the PR, hand over for review

- `git push -u origin <branch>`. Never force-push.
- **First build:** `gh pr create --base main --title "<REF>: <task title>"`. The body has a summary, how it was checked (commands and results) and the task ref.
- **Follow-up build:** the push updates the existing PR. Add a PR comment listing the feedback you addressed. Reply on each inline comment you dealt with, starting with `Fixed in <short sha>:` or `Not changed:` and why.
- `update_task` with `status: "review"`, a `result` comment, and `metadata: { pr: <url>, files: [...] }`. In a space with a GitHub repo, call `link_pull_request` for the PR unless `get_task` already lists it under `pull_requests`. `metadata.pr` still works, and is how a space without a repo records the PR. The comment covers what changed, how it works, how it was checked, and open points. Never merge the PR, and never move the task to done: the person merges, and the task is done once the PR is merged.
- Stop the worktree's Storybook dev server if you started one (the `ui-review` skill leaves it running for the person to browse; nobody does in the build loop, and a running one keeps files in the worktree open).
- Remove the worktree: `git worktree remove .worktrees/<REF>`. The branch stays, so a follow-up build can recreate it. If git refuses because of uncommitted or untracked files, leave it and say so. Never force the removal.

## Report

End with a short reply: the task ref, the PR link, what changed in a sentence or two, and anything that stopped you or still needs the person.

## After a PR is merged

When asked to close out a merged task: `git fetch origin`, check the PR is merged (`gh pr view <branch> --json state`), move the task to done, and delete the local branch with `git branch -d <branch>`. Then `git pull` in the main checkout, run `npm ci` (or `npm install`) if the pull added or renamed a workspace package (only the install creates its `node_modules/@scaffold/...` link; without it the build and the restarted servers fail to resolve the package), and rebuild (`npm run build`) so the MCP server and web UI pick up the change. They need a restart (`/mcp` to reconnect) to load the new build.
