# storybook: notes for agents

`@scaffold/storybook` is the catalogue of the web UI's components: Storybook 11 with `@storybook/react-vite`. It holds only the configuration; the stories live next to their components in the packages that own them. It has no `build` script, so `npm run build`, the build order and the server image don't include it (the Dockerfile copies its `package.json` only so `npm ci` matches the lockfile).

## Running and configuration

- Run it: `npm run storybook -w @scaffold/storybook` (http://localhost:6006, or the next free port when that one is taken, e.g. by another worktree's Storybook).
- It reads diagram-web through scaffold-web's imports of `@scaffold/diagram-web`, i.e. its `dist`, so run `npm run build` first.
- Build it: `npm run build-storybook -w @scaffold/storybook` (CI does, into `storybook-static/`, git-ignored).
- `.storybook/main.ts`: picks up `packages/scaffold-web/src/**/*.stories.tsx` and `packages/diagram-web/src/**/*.stories.tsx`.
- `.storybook/preview.ts`: loads scaffold-web's `styles.css` (which imports diagram-web's), so stories look as in the app.
- **Typechecking:** the two packages' own `tsconfig.json` exclude `*.stories.tsx` (and diagram-web's `src/stories/`), so neither needs Storybook's types and nothing of it reaches diagram-web's `dist`. This package's `tsconfig.json` includes them instead, and `npm run typecheck` runs it.

## Writing stories

- **Adding a story:** one `<Component>.stories.tsx` beside the component, in CSF 3 (`satisfies Meta<typeof X>`, callbacks as `fn()` from `storybook/test`, so they show in the Actions panel).
- The title is the area, then the component: `Tasks/Board`, `Sidebar/ListRow`, `Task drawer/ChipEditor`, `Diagram/DiagramViewer`.
- Use the shared fixtures rather than inline DTOs:
  - scaffold-web's `src/stories/fixtures/`: one file per entity (`actors`, `spaces`, `tasks`, `overview`, `docs` (collections, page trees, docs, assets, a diagram), ...); builders such as `task({ title, status })` fill in the rest.
  - `sidebar`: builds the sidebar's `SidebarDocs` and `FolderActions` from a spy factory (pass `fn`).
  - `src/stories/apply.ts`: `storyApply`, the `apply` the space settings sections take.
  - For diagrams: diagram-web's `test/fixtures.ts` with `src/stories/story-env.tsx` (`storyEnv`, a `DiagramEnv` without a server; `memorySaver`, a `DiagramSaver` that applies ops in memory).
- **Every component has a story:** each `.tsx` under scaffold-web's `src/components` and diagram-web's top-level components (`src/*.tsx`, `embed/`) has its `<Component>.stories.tsx`, or a comment in the component saying why not (diagram-web's `FocusOn` renders nothing). A new component adds its story in the same PR.

## Components that call `api`

- `.storybook/main.ts` has a Vite plugin that resolves every import of scaffold-web's `src/api` (the index) to `src/stories/api-stub.ts`, so no request reaches a server.
- Its `api` answers each call with the story's handler (`parameters: { api: { task: (ref) => taskDetail({ ref }), editChecklist: ... } }`, merged from the meta and the story), else a default from `src/stories/api-defaults.ts` (the shared reads: overview, spaces, task, activity, ...), else it rejects with an `ApiError` naming the missing handler.
- The handlers are set by the global decorator `.storybook/api-decorator.ts`, which also logs every call in the Actions panel.
- `pending()` from the stub never settles, for a loading state; `putUpload` is a handler too.
- The per-entity modules a component takes as its `client` (`api/github`, `api/runs`, ...) aren't redirected: those stories pass a stub client.

## Story tests and accessibility

- `@storybook/addon-vitest` renders every story in headless Chromium (`vitest.config.ts`, Vitest browser mode with Playwright) and runs its play function; `@storybook/addon-a11y` adds axe checks.
- Run them with `npm run test-stories -w @scaffold/storybook` or, from this package, `npx storybook tools test run` (`--changed` for the stories your changes affect). CI runs them.
- They need Chromium for the locked Playwright version: `npx playwright install chromium` once (the sandbox's `bootstrap.sh` does it).
- Accessibility runs at `a11y: { test: "todo" }` in `preview.ts`: violations are reported, not failed, until SCAFF-33 fixes the current ones and switches to `"error"`. Don't change the level to make a run pass; fix what your change caused and report the rest.
- `vitest` and `@vitest/browser-playwright` are pinned here to the exact version the other packages resolve (the provider's peer dependency is that exact Vitest); upgrade all of them together.
- A worktree's `npm ci` may lock another Playwright than the one whose Chromium is installed: when a run says the browser executable doesn't exist, run `npx playwright install chromium` in that worktree and run again.

## Agent skills

- Storybook's skills are in the root `.claude/skills/` (`component-docs`, `write-stories`, `test-stories`, `ui-review`, `storybook-setup`, `storybook-upgrade`), recorded in `skills-lock.json`.
- Their prerequisites mention a `/storybook-init` skill; it isn't installed because Storybook already is (if a skill says Storybook is missing, the worktree needs `npm ci`, not an init).
- Each is a short pointer; the real instructions come from `npx storybook skills <id>`, printed by the installed Storybook, so they match its version.
- Every Storybook CLI command runs **from this package** (`packages/storybook`), where `.storybook/` is.
- When to use them is in `packages/scaffold-web/CLAUDE.md` (and diagram-web's), which load when you work on a component.
- **Prop docs need TypeScript 6 as `typescript`.** Storybook reads props (the components manifest `component-docs` uses, Controls, the args table) through the TypeScript compiler API, which TypeScript 7 doesn't have.
  - So every package declares `"@typescript/native": "npm:typescript@^7.0.2"` (it provides `tsc`) and `"typescript": "npm:@typescript/typescript6@^6.0.2"`; a new package does the same, and a TypeScript upgrade upgrades `@typescript/native`.
  - TypeScript 6 ships a `tsc` too (through its `@typescript/old` dependency), so the root `package.json` also declares `@typescript/native`, whose bin npm links with priority, and CI checks that `tsc -v` is 7.
  - Check: `npx storybook tools docs show --id tasks-board` lists Board's props.
- **No MCP server** (`@storybook/addon-mcp`): its instructions would load into every turn, and the skills reach the same tools through the CLI.
- **Upgrading Storybook** (`/storybook-upgrade`, or `npx storybook automigrate skills --config-dir packages/storybook/.storybook` from the root to refresh the skills): the automigration also writes `.agents/skills/` and `AGENTS.md` (for other agents) and a "Storybook" section in the root `CLAUDE.md`.
  - Delete the first two, and fold any change in that section into scaffold-web's `CLAUDE.md` instead of the root.
- `ui-review` starts the dev server and leaves it running for the person to browse. In the build loop nobody browses it: stop it before removing the worktree (see `docs/task-workflow.md`).
