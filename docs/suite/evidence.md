# Evidence

**Status: built** (TASKER-37 to TASKER-39, 2026-12). The current layout is in `packages/tasker-core/CLAUDE.md` (Evidence) and `packages/tasker-mcp/CLAUDE.md`; this note keeps the design and its reasons and isn't updated per task, so where it and the code disagree, the code and the package notes are right.

Evidence is a structured record an agent attaches to a task to show what it did and that it works. Today an agent proves its work by uploading loose screenshots and writing a "result" comment. Evidence gives that proof a shape a reviewer can scan: before/after pairs side by side, test runs with pass/fail and their output, notes and links. It is part of Tasker (decided), and its images are Docs assets. Tasks in the **TASKER** space, list *Evidence*, built it.

## 1. Where the code lives

```
packages/tasker-core/src/entities/evidence/
  evidence.table.ts         evidence + evidence_sections tables
  evidence.dto.ts           EvidenceDTO, EvidenceSectionDTO (one union member per kind), EvidenceLineDTO,
                            EvidenceSummaryPart, EvidenceDetailPart
  evidence.shapes.ts        add_evidence / update_evidence / withdraw_evidence input shapes
  evidence-section-kind.ts  the kinds and their zod schemas
  evidence-status.ts        current | superseded | withdrawn
  evidence-sections.ts      pure helpers: stored bodies, section DTOs, the one-line description
  evidence-views.ts         EvidenceViews: rows to DTOs, batching the AssetPort and link registry reads
  evidence.repository.ts
  evidence.service.ts       add, update, withdraw, list for a task
  evidence.extensions.ts    TaskDetailEnricher (evidence on get_task), TaskSummaryEnricher (a count);
                            the review gate's TaskUpdateHook (§5) comes with TASKER-38
  asset.port.ts             AssetPort: the only thing Evidence needs from Docs (platform.md §3)
  index.ts
packages/tasker-core/src/db/migrations/0009_evidence.ts   registered as "tasker/0009_evidence"
packages/tasker-mcp/src/tools/evidence.ts
packages/scaffold-server/src/routes/evidence.ts
packages/scaffold-web/src/api/evidence.ts
packages/scaffold-web/src/components/task-drawer/evidence/   EvidenceList, EvidenceCard, EvidenceSection, BeforeAfter, CompareSlider,
                                                             ImageGrid, EvidenceAsset, TestRun, LinkSection, Lightbox, EvidenceHistory,
                                                             WithdrawForm, EvidenceForm, SectionEditor, AssetListEditor (TASKER-39)
packages/scaffold-web/src/task-evidence/                     outside React: evidence-assets.ts (what an asset shows as, the slider rule,
                                                             a record's images for the lightbox), evidence-draft.ts (the add form's
                                                             state and add_evidence input), test-output.ts (TASKER-39)
packages/scaffold-web/src/styles/evidence.css                (TASKER-39)
```

The `AssetPort` reaches Tasker through `TaskerNeeds.assets`: the server's `modules.ts` passes docs-core's `DocsAssetPort` with `withNeeds`, as it does Docs' attachment enrichers (decisions.md D38, D44).

## 2. Data model

**evidence**: `id` (`evd_`), `task_id`, `title` (e.g. "Login form validation"), `summary` (optional markdown, one or two sentences), `status` (`current` | `superseded` | `withdrawn`), `supersedes_id`, `withdrawn_reason`, `withdrawn_by`, `withdrawn_at`, `created_by`, `created_at`, `updated_at`, `version`.

**evidence_sections**: `id` (`evs_`), `evidence_id`, `position`, `kind`, `title` (optional), `body` (JSON text, validated by the kind's schema).

A task can have several evidence records: one per thing being proven ("the form validates", "the API rejects bad input"), and new rounds after review feedback. Resubmitting after feedback creates a new record that `supersedes` the old one; the old one stays visible, collapsed, as history. Records are editable by their author while the task is not done, so an agent can fix a mistake without a new round.

## 3. Section kinds

| Kind | Body | Shown as |
| --- | --- | --- |
| `before_after` | `before: AssetRef[]`, `after: AssetRef[]`, `caption?` | The two sides next to each other, with a slider for single same-size images. |
| `images` | `images: AssetRef[]`, `caption?` | A grid with a lightbox. |
| `test_run` | `command`, `passed: boolean`, `exit_code?`, `summary?` (e.g. "142 passed, 0 failed"), `output?` (text, kept to the last 64 KB), `output_asset?` (an asset with the full log) | A pass/fail badge, the command, the summary, and the output collapsed. |
| `note` | `markdown` | Rendered markdown. |
| `link` | `url` (any URI from platform.md §5: a PR, a doc, a file range), `label?` | A link with its resolved title. |

`AssetRef` is `{ asset: "asset://ast_...", caption?: string }`. Video assets are allowed anywhere images are.

Kinds live in `evidence-section-kind.ts`, one schema per kind, so adding a kind (a metric with a value and threshold, a terminal recording) is one schema plus one viewer component.

## 4. Agent tools

- `add_evidence` takes the task, a title, an optional summary, and the sections in one call. Asset refs must be `asset://` URIs that exist (checked through `AssetPort.describe`); `pending` assets are allowed, so the agent can call `request_upload` for all its screenshots, run the curl commands, and add the evidence in any order. Optional `supersedes` names an earlier record, which must still be current when the new one is stored (a concurrent withdraw or supersede of it fails the add with CONFLICT).
- `update_evidence` changes title, summary or sections (all of them, when given), with `expected_version`, by the record's author while the task is open. Only asset refs the record doesn't already hold are checked again, so an upload of the record's that has since expired doesn't block an edit; `withdraw_evidence` marks a current record withdrawn with a reason (its author or a human).
- `get_task` returns `evidence`: current records in full, and `evidence_history`: superseded and withdrawn ones as one line each. `query_tasks` summaries carry `evidence_count` (current records, only when there are any).
- HTTP: `GET` and `POST /api/tasks/:ref/evidence` (every record in full; add), `PATCH /api/evidence/:id`, `POST /api/evidence/:id/withdraw`.
- Every change writes an activity entry ("Added evidence 'Login form validation': 2 before/after, 1 test run (passed)").

The server instructions' workflow (step 4: "When finished...") changes to: add evidence for what you changed, then move the task to review with a `result` comment that points at it. The `result` comment stays, as the narrative; evidence is the proof.

## 5. The review gate

A space's process (the existing playbook entity, shown as "process" in `get_overview` and `get_task`) gains a setting: **evidence required for review**. When it's on, moving a task to a `review`-category status fails with code `BLOCKED` unless the task has at least one `current` evidence record whose assets are all `ready`. The hint says what is missing and to call `add_evidence`. Humans moving a task in the web UI see the same message, and can override it (the move goes through with `override_evidence: true`, logged in activity).

The gate is a `TaskUpdateHook` in `evidence.extensions.ts` (plus a `TaskCreateHook` that stops agents creating a task straight into a review status in a gated space). Built in TASKER-38: only humans can override, `release_task` with a review status is gated in one transaction with the release, superseded and withdrawn records don't count, and the setting lives in a `process_settings` table next to the playbooks, set per space in Space settings or instance-wide with `scaffold-admin process set` (decisions.md D46).

## 6. Web UI

In the task drawer, an **Evidence** section above the conversation: one card per current record (title, summary, sections in order), superseded records collapsed below. A before/after section shows the two sides next to each other with labels; one image each gets a drag slider. Clicking an image opens a lightbox that can step through every image in the record. A `test_run` shows its badge and summary, with the output in a collapsed, scrollable, monospaced block. Assets still uploading show a placeholder.

Humans can add evidence too (a simple form: title, then sections), but the main author is expected to be an agent.

Built in TASKER-39; decisions.md D45 records the choices.

## 7. Testing

Service tests with a fake `AssetPort`; the review gate with the setting on and off, with pending assets, and with the override. An MCP smoke test step: `request_upload`, PUT, `add_evidence`, `get_task` shows it.
