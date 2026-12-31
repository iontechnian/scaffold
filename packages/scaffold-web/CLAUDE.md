# scaffold-web: notes for agents

The layout of `@scaffold/scaffold-web`, an adapter: it follows the same one-file-per-unit rule. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

Paths are under `scaffold-web/src/`. Keep a component file under about 150 lines; split along the lines below when it grows past that. A component with several pieces gets a folder of them next to it, one file per unit.

## API, styles and sign-in

- `api/<entity>.ts`: the REST calls per entity, combined into `api` by `api/index.ts`.
  - `api/client.ts`: fetch and auth; its `req` sends `credentials: "same-origin"` and `X-Scaffold-Request: 1` on every call and never a token (`forgetStoredToken`, run once by `main.tsx`, removes one an older version stored).
  - `api/types.ts`: the DTO re-exports.
  - `api/session.ts`, `api/users.ts`: the session and user routes.
- `styles/<area>.css`: one area's styles; `styles.css` only `@import`s them **in cascade order** (later rules win ties, so order matters; that's why components don't import their own CSS).
- `App.tsx`: sign-in (D87). It asks `api.session()` who is signed in (again, with `session-retry.ts`'s growing wait, while a failure other than a 401 leaves it unknown), shows `components/SignIn` on a 401, and, signed in with the cookie, gives the sidebar Sign out and Change password.
  - `components/SignIn`: username and password, `api.signIn`, `POST /api/session`.
  - `components/account/`: `AccountActions`, `ChangePasswordDialog`.
- `api-failure.ts`: `failureMessage`, for a dialog's failed request: an expired session calls `onAuthRequired`, else the message with its hint. `Modal` and the saved-view dialogs take `onAuthRequired` for it, and every dialog and sidebar action passes it.

## Workspace

- `Workspace.tsx`: the signed-in app, kept to layout and wiring.
  - Its state lives in `hooks/`: `useRoute` (the URL-hash route in `route.ts`), `useTasks`, `useSavedViews`, `useSearch`, `useLiveTick`.
  - Its header and dialogs are `components/workspace/` (`TopBar`, `WorkspaceDialogs`).
  - `workspace/TaskContent`: the tasks' content below the filters.
- Uploads from the web go through `api/uploads.ts`, `upload-files.ts`, `upload-tracker.ts` (`UploadTracker`, a set of uploads outside React, so they can outlive a component) and `hooks/useUploads.ts` (progress in `components/UploadList.tsx`): the same one-time URL flow agents use; reuse them wherever the app takes files (D42).

## Core task screens (in `components/` unless named)

- `Board.tsx`: the board, one column per status (`columnsFor`).
- `ListView.tsx`: the table view, with custom field cells.
- `QuickAdd.tsx`: the one-line new task form under both.
- `FilterBar.tsx`: the board's and list's filters, kept in the URL hash by `src/filters.ts` and convertible to and from saved views; `FolderFilter.tsx` is its folder select, on a space with folders.
- `ViewDialogs.tsx`: save as, rename and delete a saved view.
- `Checklist.tsx`: the drawer's checklist.
- `ActivityFeed.tsx`: the activity feed (`ActivityRow`).
- `TaskDrawer.tsx`: one task; its pieces are `task-drawer/`:
  - `EditableTitle`; `EditableMarkdown` (the description); `ChipEditor` (assignees, tags); `Prop` and `Section` (layout); `LinkList` (subtasks and dependencies); `AddSubtask`.
  - `DateInput`: the due date, saved only once `src/date-input.ts` calls it a whole day.
  - `TaskFields` with `FieldInput`: custom fields.
  - `TaskConversation` with `CommentComposer`: comments and activity.
  - `Attachments`: its pieces in `task-drawer/attachments/` (`AttachmentRow`, `AssetPreview`, `DocPicker`), its logic outside React in `src/task-attachments/` (display, order, reorder, uploads, `subject-attachment-reads.ts`).
  - `EvidenceList`, the Evidence section: its pieces in `task-drawer/evidence/` (cards, before/after and slider, test runs, lightbox, history, the add form), its logic in `src/task-evidence/` (`evidence-assets.ts`, `evidence-draft.ts`, `test-output.ts`), D45.
- `SpaceSettings.tsx`: name, description, archiving, statuses, fields and process; its pieces are `space-settings/`:
  - Statuses: `StatusList`, `StatusRow`, `NewStatus`, `DeleteStatusDialog`, `categories.ts`.
  - Custom fields: `FieldList`, `FieldRow`, `NewField`, `OptionEditor`, `field-types.ts`.
  - Process: `ProcessSettings`, `Playbooks`, `PlaybookEditor`, `PlaybookHistory`; `runner_merges_prs` has its label in `ProcessSettings.tsx` with the others.
  - `SpaceForm`.
  - Its GitHub section (the space's repo, set or cleared by admins, read-only for members, a note linking to the GitHub screen when GitHub isn't connected) is `components/github/SpaceRepoSection` (with `SpaceRepoCard`, `SpaceRepoForm`; its `client` is `api/space-repos.ts` by default).

## Sidebar

- `sections.ts`: the sidebar's top-level sections (one per tool); there is one, so no tabs show.
- `Sidebar`: holds the brand, the sections and the navigation as its children.
- `sidebar/`:
  - `TasksNav`: the task views, All docs, saved views and the spaces.
  - `SectionNav`: the top-level sections; nothing while there is one.
  - `SpaceGroup`: one space: its row `SpaceRow` (with `AddMenu`: new list, collection, folder), then its tree, `SpaceLists`.
  - `SpaceLists`: over `space-tree.ts` (`spaceTree`: folders first, then lists, then collections by name; `groupCollections`), with `FolderGroup`, `ListRow` with its menu and `CollectionRow`.
  - `CollectionRow`: the open collection's `docs/DocTree` below it; its `CollectionMenu` renames, archives and moves it between folders and spaces through `collection-moves.ts`, with the dialogs in `docs/CollectionDialogs.tsx` and `docs/MoveCollectionDialog.tsx`.
  - `NoSpaceGroup`: collections without a listed space (D60).
  - `ListMenu`, `FolderMenu`, `CollectionMenu`, `AddMenu`: the row menus; they share `hooks/useDropdown.ts`, which closes them on an outside press or Escape (`dropdown.ts`).
  - `sidebar-docs.ts`: `SidebarDocs`, what collection rows do, built by `hooks/useSidebarDocs.ts`, whose dialogs are `docs/DocsDialogs`.
  - `useCollapsedSpaces`: collapsed spaces, over `collapsed-spaces.ts` (kept per browser, like `collapsed-folders.ts`) and `route-space.ts` (the space an opened list, task, saved view or collection expands).
  - `ArchivedSpaces`: the archived spaces, each opening its settings to unarchive.
  - `SpaceArchive`: a space's archived folders and lists, with Restore.
  - `folder-actions.ts`: what the sidebar can do to a folder or list.

## Links and embeds

- `links.ts`: links between tools (`task://`, `space://`, `list://`, `folder://`, `doc://`, `asset://`) map to routes in this one table, which markdown rendering (`markdown-links.ts`) and diagram inspectors use. It opens `github-pr://owner/repo/42` on GitHub in a new tab: a table entry may return `{ external: url }` instead of a route.
- `link-targets.ts`: `settleLinkTarget` settles a list or folder link opened by name, or by id without its space, on the space key and ids (from the overview, or `api.describeLinks` for an archived one).
- `link-target-settler.ts`: `LinkTargetSettler` applies it (a describe in flight survives re-renders, a failed one is retried), through `hooks/useLinkTargets.ts`.
- `hooks/useAssetEmbeds.ts`: fills embedded `asset://` images in with signed URLs.
- Embedded diagrams (`![caption](doc://...)`, a placeholder from `doc-embeds.ts`) are drawn by `hooks/useDocEmbeds.tsx` with the lazily loaded `components/docs/EmbeddedDiagram.tsx`, each inside `EmbedBoundary.tsx` (the plain link on failure), its reads cached in `doc-embed-cache.ts` (D57).
- A page's own diagrams (docs.md §10.4 and §10.5, DOCS-20): `diagram-blocks.ts` (block ids, the `block=doc_x:node=api` section, which owned diagrams the text embeds). `EmbeddedDiagram` adds "Full screen" and, for an owned one, "Edit diagram" (no "Open diagram"), both `components/docs/DiagramOverlay.tsx`, `DiagramDoc` over the window. `DocView` sends an owned diagram's own link to its page at that section; `MarkdownPage` scrolls to the block and passes the selection down through `embed-focus.ts`'s context, read by `useDocEmbeds`. `components/docs/UnusedDiagrams.tsx` lists those the text no longer embeds, under the page and the editor.
- Task-list sections (docs.md §10.5, DOCS-21): `task-blocks.ts` (the fence's text, `TaskBlockView` from a resolved `BlockDTO`, `taskBlockRoute` for "Open as a list", the Insert form's YAML and fresh id), `task-block-markdown.ts` (the `<div data-tasks>` placeholder), `task-block-cache.ts` (`resolveTaskBlocks`, batched `api.resolveBlocks` from `api/blocks.ts`, cached by text and refresh count), `task-block-refresh.ts` (the count, moved by `useLiveTick` and window focus). `hooks/useTaskBlocks.tsx` draws `components/docs/TaskListBlock.tsx` in each placeholder; `TaskBlockStatus.tsx` is the editor's line under a block being edited.
- Mermaid blocks (docs.md §10.5, D101, DOCS-22): `mermaid-markdown.ts` (the `<div data-mermaid>` placeholder), `mermaid-blocks.ts` (the lazily imported library, strict, drawings cached by source and theme, `withId` giving each shown copy its own ids). `hooks/useMermaidBlocks.tsx` draws `components/docs/MermaidDiagram.tsx` (debounced, Mermaid's message under the source on a bad diagram) in each placeholder, with the theme from `hooks/useColorScheme.ts`. Keep `mermaid` behind the dynamic import, out of the main bundle.

## Docs and diagrams (`components/docs/`, docs.md §8)

- `DocTree`: in the sidebar; each row's `DocMenu`, and its foot's Show archived toggle (the tree read with `include_archived`, archived docs greyed with their badge).
- Archive, restore and delete (DOCS-14): `doc-actions.ts` (`DocActions`, built by `useSidebarDocs`, used by `DocMenu` and the doc header's `DocHeaderActions`; Delete permanently only for admins). Archive and delete ask in `DocRemovalDialog` (opened through `DocsDialogs`), which counts the subtree from the whole tree (`doc-subtree.ts`); after it, `useSidebarDocs`'s `docRemoved` leaves the open doc for its parent and drops a deleted doc's drafts.
- `DocsMain`: with `DocsHome`, All docs, and its `ArchivedCollections`, the archived collections with Restore, over `archived-collections.ts`.
- `DocView`, `MarkdownPage`, `AssetView` (the reusable file viewer), ...
- `editor/`: the markdown page editor (D42, D98): `DocEditor` (title, save, conflicts, the Live/Source/Reading switch in `editor-mode.ts`), `MarkdownInput`, `ConflictPanel`, ..., with `drafts.ts` (the kept drafts and their uploads) and `save-draft.ts` (the save).
  - `InsertDiagram`: Insert diagram, `api.createPageDiagram` (`embed: false`), its embed put in by the editor handle's `insertBlock` at `block-insert.ts`'s place.
  - `InsertTaskList`: Insert task list, a ```tasks block from a filter (`task-list/FilterFields`) or picked refs (`task-list/TaskPicker`), put in the same way.
  - `MarkdownInput` lazily loads `LiveEditor` (CodeMirror 6, its own chunk; keep every `@codemirror` import behind it). The draft is the one source of the text: edits are written to it, and its own rewrites come back as `live/text-change.ts`'s smallest change, kept out of undo (and a new base resets it), so undo never restores text the draft replaced. `EditorLoadBoundary` falls back to a plain textarea if the chunk fails to load.
  - `live/`: the live preview, one piece per file. Each in-line piece is a `NodeDecorator` table by syntax node (`headings`, `emphasis`, `links`, `lists`, `code-blocks`, `quotes`, `images`), combined in `live-preview.ts` and run by `inline-decorations.ts`. Syntax shows only where `reveal.ts` says the cursor is.
  - Blocks drawn over their lines (`tables.ts`, `embeds.ts`, `task-blocks.ts`, `mermaid-blocks.ts`) are `BlockWidgetSource`s registered with `blockWidgets.of(...)` (`block-widgets.ts`; several may share a node, the first that answers draws it); a source's optional `revealed` widget goes under the block while the cursor is in it (a tasks block's status, `task-status-widget.tsx`; a mermaid block's live diagram, `mermaid-preview-widget.tsx`). A new block is one more source. Images, embeds and tables render through the app's `Markdown` in `markdown-widget.tsx`.
- `DiagramDoc.tsx`: a diagram doc, loaded with `React.lazy` so React Flow stays out of the main bundle: diagram-web's `DiagramViewer` given the app's `Markdown` and link table and `api.describeLinks` (`api/links.ts`). A `#node=`/`#edge=` fragment travels in the route's `section`, and `styles/diagram-docs.css` lets the canvas fill the main area.
- The doc's Edit button swaps in `DiagramEditor` (the app's `DiagramSaver`: `api.applyDiagramOps` in `api/diagrams.ts`; its link picker searches tasks and docs), and a collection row's "New diagram" (beside "New page", `DocsDialogs`) creates an empty one (D58).

## Admin and account screens

- `components/users/`: the Users screen (`view=users`, for human admins signed in as themselves, `components/users/can-manage-users.ts`): `UsersPage`, `CreateUserForm`, `UserRow`, `ResetPasswordDialog`, reusing the token screen's styles.
- `components/tokens/`: the Access tokens screen (`view=tokens`, opened from the sidebar's foot), with `api/tokens.ts`, `access-tokens/mcp-config.ts` (the `.mcp.json` snippet), `access-tokens/cli-login.ts` (the `scaffold login` line) and `styles/tokens.css`:
  - `TokensPage`, `TokenRow`, `IssueTokenForm` (admins), `SecretDialog` (a new secret, shown once), `CopyButton`, `AgentTokenForm`.
  - `CliTokenForm`: makes a CLI token for `scaffold login` (D95).
- `components/cli-login/`: the page `scaffold login` opens (`view=cli-login&code=...`, D97), with `api/cli-logins.ts` and `styles/cli-login.css`; the token goes to the CLI, never to the page.
  - `CliLoginPage`; `CliLoginRequest`: the code to compare with the terminal's, where the request came from, the token's label and role, Approve and Deny.
- `components/github/`: the GitHub connection screen (`view=github`, beside the tokens screen in the sidebar's foot for human admins signed in as themselves, `components/github/can-manage-github.ts`), with `styles/github.css`:
  - `GitHubPage`: takes its requests as a `client`, `api/github.ts` by default, so its story passes a stub.
  - `GitHubConnectionCard`, `GitHubConnectForm`, `GitHubPermissions`.

## A task's pull requests (github.md §5 and §10)

- `components/github/PullRequests.tsx`: the drawer's Pull requests section, hidden without the space's `github`; its `client` is `api/pull-requests.ts` by default; rows `PullRequestRow`, badges `PrStateBadge` and `PrIcon`, the form `LinkPullRequestForm`.
- Its Refresh runs sync now for the task's space (`POST /api/github/sync`, `client.syncPullRequests`) and then rereads the task, showing a skipped, rate-limited or failed sync in the section by `src/task-pull-requests/sync-problem.ts`.
- Cards and list rows show `PrCardBadge` from `pr_summary`.
- `src/task-pull-requests/pr-display.ts`: the labels and the unlink confirm text.
- Colours are the `--pr-*` tokens in `styles/github.css`.

## Runners (docs/suite/runner.md §7)

- `components/runners/RunnersPage`: the Runners screen (`view=runners&runner=<name>`, opened from the sidebar's foot for anyone signed in); its `client` is `api/runners.ts` by default; it rereads on the live tick and every 30 seconds, since heartbeats write no activity.
  - `UsageOverview` (D85): usage across sandboxes over 5 hours and 7 days per runner and in total, beside their budgets; `api.runnerUsage`, `GET /api/runner-usage`, read on its own so its failure hides nothing else.
  - `RunnerList`, and the selected runner's `RunnerDetail`:
    - `RunnerSummary`: status, version, sandbox, budgets, last heartbeat.
    - `RunnerSpaces`: admins assign and unassign; no release control (D73).
    - `RunnerWork`: its open runs as `OpenRunRow`s (working on, and the PRs waiting for the person, D75), each with its run's and task's spend against the runner's budgets as `BudgetMeter`s.
    - `RunnerQuestions`: `GET /api/runners/:runner/questions`.
- `components/runners/TaskRuns`: the drawer's Runs section, hidden when the task has none; its `client` is `api/runs.ts`; each run a `RunCard` with `RunStages`; badges `RunStatusBadge` and `RunnerStatusBadge`.
- `src/runs/run-display.ts`: labels and formatting (usage, PR, session ids); `src/runs/budget-display.ts`: budgets'.
- Colours are the `--run-*` tokens in `styles/runners.css`. DTO types come from `@scaffold/runner-core` (type-only).

Tasker features that span packages (folders, milestones, custom prompts, evidence, playbooks and process settings) are described once, in `packages/tasker-core/CLAUDE.md`, including their MCP tools, routes and web pieces.

## Storybook

For every change to how the UI looks (you create, change or delete a component, story, style or theme), in order. Run the Storybook commands from `packages/storybook`; how it is set up is in `packages/storybook/CLAUDE.md`.

1. Before you edit a file, `/component-docs`: look up the components to reuse, with their props and usage examples.
2. `/write-stories`: every component you create or change gets its `<Component>.stories.tsx` beside it, built from the fixtures in `src/stories/fixtures/`.
3. `/test-stories`: `npx storybook tools test run --changed` (or `npm run test-stories -w @scaffold/storybook` for all). Accessibility violations are reported, not failed: fix those your change caused and report the rest.
4. Show the result: a screenshot of the changed stories as task evidence. When the person is in the conversation, offer `/ui-review` (a Storybook page of the affected stories).

Story files are excluded from this package's `tsconfig.json`; the storybook package typechecks them.

A component that calls `api` gets its answers in the story from `parameters.api` (`src/stories/api-stub.ts`, with defaults in `src/stories/api-defaults.ts`; how it works is in `packages/storybook/CLAUDE.md`), so it needs no `client` prop just for its story.
