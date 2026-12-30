# tasker-core: notes for agents

The layout of `@scaffold/tasker-core`, and the Tasker features that span packages. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

## Layout

`packages/tasker-core/src/` (imports the shared helpers from `@scaffold/platform-core`):
- `entities/<entity>/`: everything about one entity (checklist, comment, custom-field, custom-prompt, dependency, evidence, folder, list, overview, playbook, space, status, task, view; actor, token and activity are platform-core's):
  - `<entity>.table.ts`: the Kysely table interface (internal; not exported from the package).
  - `<entity>.dto.ts`: the API output types.
  - `<entity>.shapes.ts`: zod input shapes plus their inferred `*Input` types. Extra concerns get their own file (`task-claim.shapes.ts`, `field-values.shapes.ts`).
  - Small vocabulary files for enums/constants (`status-category.ts`, `priority.ts`, `comment-kind.ts`, ...).
  - `<entity>.service.ts`: the entity's behaviour, a class whose dependencies arrive through its constructor. Big entities split by concern (`task-query.service.ts`, `task-write.service.ts`, `task-claim.service.ts`).
  - `<entity>.repository.ts`: lookups other services reuse (`SpaceRepository.resolve`, `TaskRepository.resolveRow`, ...), with the current error hints. Stateless; every method takes the executor.
  - `<entity>.extensions.ts`: how the entity takes part in *another* entity's operations (see extension points below).
  - `<entity>.links.ts`: the `LinkResolver` for a URI scheme the entity owns (`task://`, `space://`, `folder://`, `list://`), registered on `taskerModule.links` in `module.ts`.
  - `index.ts`: the entity's public barrel (everything except tables).
  - An entity may import another entity's *types* or shapes. Cross-entity fields on a DTO are declared by the entity that owns them as a `*Part` interface (e.g. `ChecklistSummaryPart`).
  - Those parts are composed into the DTO in one line (`TaskSummary extends TaskSummaryBase, ChecklistSummaryPart, FieldsSummaryPart`).
- `entities/index.ts`: one `export *` line per entity; `src/index.ts` re-exports it.
- `needs.ts`: `TaskerNeeds`, what other modules supply through `withNeeds` (all optional; `scaffold-server/src/modules.ts` wires them, decisions.md D38):
  - `processSettings`: other modules' process settings.
  - `detailEnrichers` and `summaryEnrichers`: appended to Tasker's own in `container.ts`.
  - `assets`: the `AssetPort` evidence checks and shows its screenshots and logs through (Docs' `DocsAssetPort`; without it, evidence can't reference assets; decisions.md D44).
  - `spaceParts`: `SpaceDtoPart`s appended to Tasker's own (GitHub's `SpaceRepoPart`, SpaceDTO's `github`, declared by Tasker in `entities/space/space-github.dto.ts`; decisions.md D64).
  - `spaceUnarchiveHooks`: run by `SpaceService.updateSpace` in its transaction when a space is unarchived (GitHub's `RelistOnUnarchive`).
  - Other modules' implementations match the interfaces structurally, and Tasker declares the DTO fields they fill (e.g. `TaskAttachment`; GitHub's get_task `pull_requests` and summaries' `pr_summary` in `entities/task/task-pull-request.dto.ts`, D65).
- `db/schema.ts`: only the `DB` interface (`extends PlatformDB`), one line per Tasker table.
- `db/migrations/NNNN_name.ts`: one migration per file, registered in `db/migrations/index.ts` (new ones as `tasker/NNNN_name`).
- `db/migrate.ts`: a wrapper over platform-core's migrator.
- `module.ts`: `taskerModule`, Tasker as a scaffold module.
- `shared/`: what stays Tasker's own: `db.ts` (`Db` bound to Tasker's `DB`) and `instance-scope.ts`. Everything else shared is in platform-core.
- `container.ts`: **the composition root.** `createServices(root, scope, platform)` (called through `taskerModule`; `platform` holds the platform's `actors`, `tokens` and `activity` services) wires every repository, extension and service.
  - Plain constructor injection: no DI library, no decorators/reflection.
  - `root` holds the database, its location, the `Clock` and the `IdGenerator`; `scope` (`ActorScope`) holds the acting actor and `via`.
  - It runs once per scope (per HTTP request), so keep construction cheap: no I/O in constructors.
- `service.ts`: `TaskerService`, **a facade only** over platform-core's `Scaffold` opened with `taskerModule`.
  - `open`/`as`/`actingAs`/`authenticate` create a scope and expose `svc.services` (the container's services for that scope); the remaining methods are one-line delegations kept for the tests and as tasker-core's convenience API. No SQL or logic here.
  - **Adapters don't call them:** MCP tools, resources, prompts, HTTP routes and the admin CLI call `svc.services.<entity>.<method>()` directly (e.g. `s.services.tasks.queryTasks(a)`, `c.get("svc").services.taskWrites.updateTask(...)`), so a new entity method needs no facade line.
  - The service keys are the fields of `Services` in `container.ts` (`tasks` is the query service; writes are `taskWrites`, leases `claims`).

## Extension points

Interfaces in `entities/task/task-extensions.ts` and `entities/space/space-extensions.ts` let an entity add to another's behaviour without editing it. Implementations live in the contributing entity's `*.extensions.ts` and are registered in `container.ts`, one line each.
- `TaskSummaryEnricher`: fields on task summaries.
- `TaskDetailEnricher`: fields on get_task.
- `TaskCreateHook`/`TaskUpdateHook`: inside create/update transactions.
- `TaskQueryExtension`: rewrite or filter query_tasks.
- `SpaceDtoPart`: fields on SpaceDTO; each part sees the DTO built so far and may replace a field, as folders take their lists out of `lists`.
- `SpaceUnarchiveHook`: inside the unarchive's transaction; only other modules supply one today.

## Folders

`entities/folder/`: an optional level between a space and its lists.
- `lists.folder_id`, null for a list directly in its space; migration `0011_folders.ts`, registered as `tasker/0011_folders`.
- `FoldersSpacePart` adds `SpaceDTO.folders` only when the space has folders, so a space without any looks as before.
- `FolderQueryFilter` is the `folder` filter of query_tasks and claim_task.
- Lists are renamed, moved and archived with `ListService.updateList` (MCP `update_list`, `PATCH /api/lists/:list`).
- `folder.links.ts`: `folder://KEY/Folder name` (stable `folder://fol_...`, D59), which Docs uses to put collections in folders.
- MCP `create_folder`/`update_folder` in `tasker-mcp/src/tools/folders.ts`, routes in `scaffold-server/src/routes/folders.ts`, `scaffold-web/src/api/folders.ts`.
- Web: `space-lists.ts` (`allLists`) gives every visible list of a space, folders included; use it rather than `space.lists` when looking a list up.
- Saved views store a `folder` filter too (by name, checked by `ViewService`); the web keeps it as a folder id in the route.
- Web: `folder-filter.ts` (`findFolder`, `activeFolder`, `folderSpace`) decides when that filter applies (a space board with no list open; `hasFilters` counts it only then) and which space an instance-wide view opens on.
- Web: `components/FolderFilter.tsx` shows it in the filter bar, only for spaces with folders.

## Milestones

A list may be a milestone (`lists.milestone` 0/1 and `lists.due_at`, migration `tasker/0013_list_milestones`), set with `create_list`/`update_list` `milestone` and `due_at`.
- `ListDTO` has `milestone` and `due_at` on every list and, for milestones only, `progress` (`{ done, total }` over top-level, non-archived tasks; cancelled ones count in neither).
- `entities/list/milestone-progress.ts`: `withMilestoneProgress` fills `progress`, one grouped query per batch, from `ListRepository` and, for SpaceDTO, `MilestoneProgressSpacePart` (registered before `FoldersSpacePart`).
- `list-activity.ts`: words the activity summaries; `list.links.ts` is the `list://` resolver.
- Web: `components/milestone/` (`MilestoneHeader`, `MilestonePanel`, `MilestoneProgressBar`) is the header `workspace/TaskContent` shows above a milestone list's board, reusing the drawer's `EditableMarkdown` and `task-drawer/DateInput`.
- Web: its `Attachments` are on the list's `list://lst_...` link, read by `hooks/useSubjectAttachments.ts` (decisions.md D61).
- Web: `sidebar/ListMenu` has "Make milestone"/"Make plain list" (through `FolderActions.setMilestone`); styles are in `styles/milestones.css`.
- Web: a due date (a task's on cards and list rows, a milestone's in its header) is shown by `due-day.ts` (`dueDay`), which reads it as the stored calendar day, not as an instant, so it isn't a day early west of UTC.

## Custom prompts

`entities/custom-prompt/` (decisions.md D47): MCP prompts admins define (name, arguments, `{{arg}}` template body), instance-wide.
- `custom-prompt-rules.ts` checks a definition; `prompt-template.ts` finds and fills placeholders; `builtin-prompt-names.ts` lists the names they can't take.
- `svc.services.customPrompts` (`CustomPromptService`: list, get, render, set, delete). Migration `tasker/0012_custom_prompts`.
- tasker-mcp's `prompts/custom.ts` (`registerCustomPrompts`, async, in `taskerMcp.latePrompts`) registers them when the server is built, skipping a name a module's prompt uses.
- Routes `GET /api/prompts`, `GET`/`PUT`/`DELETE /api/prompts/:name` in `scaffold-server/src/routes/custom-prompts.ts`; the CLI's `scaffold prompt` in `scaffold-cli/src/commands/prompt.ts`.
- Writes are admin-only, like playbooks (decisions.md D48), and made with the CLI.

## Tasks blocks in Docs pages

A page's ```` ```tasks ```` blocks (docs/suite/docs.md §10, D100; Docs owns the kind, `docs-core/src/entities/block/tasks.block.ts`) are answered by Tasker:
- `entities/task/task-list.service.ts`: `TaskListService` (`svc.services.taskLists`): a filter through `TaskQueryService.queryTasks` (so `view` and `me` mean what they mean in `query_tasks`), after checking its statuses (a name in the space, any space without one, or a category; VALIDATION listing them), or `ids` in order with unknown refs as `missing` and archived ones kept, flagged `archived: true`. Also `taskListFilterShape`/`TASK_LIST_FILTER_KEYS` (`queryTasksShape` without `offset` and `include_archived`) and `checkTaskListFilter`, the save-time check (no names resolved).
- `src/task-list.ts`: `TaskerTaskList`, Docs' `TaskListPort` matched structurally, passed as `DocsNeeds.taskList` in `scaffold-server/src/modules.ts`: builds Tasker's services for the reader's scope (once per caller) and calls `taskLists`, so a block shows only what that reader's `query_tasks` would.
- HTTP: `POST /api/docs/blocks/resolve` (`scaffold-server/src/routes/doc-blocks.ts`, `svc.services.blocks`); MCP: Docs' instructions describe the syntax.

## Evidence

`entities/evidence/` (docs/suite/evidence.md, decisions.md D44): structured proof of work on a task. Besides the usual files:
- `evidence-section-kind.ts`: one zod schema per section kind (`before_after`, `images`, `test_run`, `note`, `link`); a new kind is one schema there, its DTO in `evidence.dto.ts` and its cases in `evidence-sections.ts`.
- `evidence-sections.ts`: pure helpers: stored bodies, section DTOs, the one-line description.
- `evidence-views.ts`: `EvidenceViews`, rows to DTOs, one `AssetPort` and one link registry read per batch.
- `asset.port.ts`: the `AssetPort` Tasker declares.
- `evidence.extensions.ts`: `EvidenceDetail` (get_task's `evidence` and `evidence_history`), `EvidenceSummary` (`evidence_count`) and `EvidenceReviewGate`.
  - `EvidenceReviewGate`: the `TaskUpdateHook` that blocks a move to review without evidence when the space's process setting `evidence_required_for_review` is on, with a humans-only `override_evidence`.
  - It is also the `TaskCreateHook` that stops agents creating a task in a review status there (decisions.md D46).
- Migration `db/migrations/0009_evidence.ts`, the first registered as `tasker/0009_evidence`.
- MCP tools `add_evidence`, `update_evidence`, `withdraw_evidence` in `tasker-mcp/src/tools/evidence.ts`; routes in `scaffold-server/src/routes/evidence.ts`; `scaffold-web/src/api/evidence.ts`.

## Playbooks and process settings

Playbooks (`entities/playbook/`: the process text of the `plan_goal`/`review_task` prompts):
- `svc.services.playbooks`: `getPlaybook`, `getPlaybooks`, `setPlaybook`/`resetPlaybook` (admin-only) and `playbookHistory` (one level's changes from the activity log, decisions.md D49).
- MCP `get_playbook`, `set_playbook`, `reset_playbook` in `tasker-mcp/src/tools/playbooks.ts`.
- Routes in `scaffold-server/src/routes/playbooks.ts`, also `GET /api/playbooks/:name?space=` and `GET /api/playbook-overrides` (`listPlaybooks`), for `scaffold playbook`.
- Web: admins' editors in Space settings' Process section (`space-settings/Playbooks.tsx`, `PlaybookEditor.tsx`, `PlaybookHistory.tsx`, the diff from the docs editor's `DiffView`).
- Web: `src/playbook-draft.ts` decides when a changed stored text replaces the draft.

Process settings live with the playbooks (`process-setting.*.ts`; table `process_settings`, migration `tasker/0010_process_settings`):
- `entities/playbook/process-settings.ts`: Tasker's own, one entry per setting, each a `ProcessSettingDefinition`; other modules' arrive as `TaskerNeeds.processSettings` (GitHub's two PR automation settings).
- `process-setting-registry.ts`: `ProcessSettingRegistry`, built per container from both, is what the repository, service and `process` views read.
  - Names are checked at call time with VALIDATION listing the valid ones, so a stored value of a setting no loaded module defines is ignored.
- Changed only by human admins: Space settings' `space-settings/ProcessSettings.tsx` through `routes/process-settings.ts` (whose `/api/process` is the instance-wide level), or `scaffold settings set`.
- `process-view.ts` (`spaceProcessSettings`): the one rule for get_overview's and get_task's `process`: each setting someone set, `false` included, except `new_tasks_start_in_backlog` in a space without a backlog status.
- `ProcessSettingRepository.effectiveAll` reads them for a space in one query.

## Adding an entity

1. Create `entities/<name>/` with its table, dto, shapes, repository/service and `index.ts`.
2. Add a line to `entities/index.ts`, `db/schema.ts` and platform-core's `shared/ids.ts`.
3. Add `db/migrations/NNNN_<name>.ts` plus its line in the registry.
4. Construct its service in `container.ts` (and register any extensions there) so it's reachable as `svc.services.<name>` (no facade line needed; add one to `service.ts` only if the tests want the shorthand).
5. For agents, add `tasker-mcp/src/tools/<name>.ts` and register it in `module.ts`.
6. For the web UI, add `scaffold-server/src/routes/<name>.ts` and register it in its module's route group (`routes/tasker.ts`), then `scaffold-web/src/api/<name>.ts` (one line in `api/index.ts`) and, for new styles, `styles/<name>.css` (one `@import`).
