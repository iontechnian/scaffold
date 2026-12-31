# Decisions and open questions

Short ADR-style records, one file each in [decisions/](decisions/); this file is the index. A reference such as "decisions.md D44" means the entry listed here. Read the files a task names rather than the whole folder.

**Adding one** when a task settles something: a new file `decisions/D<n>-<short-slug>.md` holding the record in the same form as the others (`**D<n> (date, task). Title.** Text`), plus one line here. Take the next free number from this index on `origin/main` when you open the PR; if another PR takes the same number first, renumber yours when you merge `main` in. Change the status of an old one in its file (and its line here) rather than deleting it. One that amends, replaces or supersedes an older decision says so in its header (`amends D<m> (k)`), and the older one points back: "(amended by D<n>)" at the end of its line here and a one-line note at the top of its file (`> **Amended by D<n>** (date): what no longer holds.`); `scripts/task/test/decision-links.test.mjs` checks it.

## Decided

- [D1](decisions/D1-scaffold-is-a-suite-of-tools-that-help-agents-work.md) (2026-12-01, planning) scaffold is a suite of tools that help agents work on projects
- [D2](decisions/D2-docs-comes-first-evidence-and-diagram-build-on-it.md) (2026-12-01, planning) Docs comes first; Evidence and Diagram build on it
- [D3](decisions/D3-pull-the-shared-layer-out-of-tasker-before.md) (2026-12-01, planning) Pull the shared layer out of Tasker before building Docs
- [D4](decisions/D4-one-server-one-database-one-mcp-endpoint-one-web.md) (2026-12-01, planning) One server, one database, one MCP endpoint, one web app for all tools
- [D5](decisions/D5-modules-talk-through-ports-declared-by-the-module.md) (2026-12-01, planning) Modules talk through ports declared by the module that needs them, wired by the server's composition
- [D6](decisions/D6-tools-refer-to-each-other-with-uris.md) (2026-12-01, planning) Tools refer to each other with URIs
- [D7](decisions/D7-existing-migration-names-never-change-new-ones-are.md) (2026-12-01, planning) Existing migration names never change; new ones are prefixed by module
- [D8](decisions/D8-files-are-stored-outside-the-database.md) (2026-12-01, planning) Files are stored outside the database
- [D9](decisions/D9-agents-upload-through-one-time-upload-urls-never.md) (2026-12-01, planning) Agents upload through one-time upload URLs, never base64 in a tool call
- [D10](decisions/D10-docs-have-no-version-history-for-now.md) (2026-12-01, planning) Docs have no version history for now
- [D11](decisions/D11-agents-read-docs-by-outline-and-section-not-whole.md) (2026-12-01, planning) Agents read docs by outline and section, not whole
- [D12](decisions/D12-evidence-is-an-entity-inside-tasker.md) (2026-12-01, planning) Evidence is an entity inside Tasker
- [D13](decisions/D13-a-space-can-require-evidence-before-review.md) (2026-12-01, planning) A space can require evidence before review
- [D14](decisions/D14-diagrams-are-editable-on-a-canvas-in-the-web-ui.md) (2026-12-01, planning) Diagrams are editable on a canvas in the web UI
- [D15](decisions/D15-a-diagram-keeps-its-meaning-and-its-layout-apart.md) (2026-12-01, planning) A diagram keeps its meaning and its layout apart
- [D16](decisions/D16-diagrams-change-through-operations-against-a.md) (2026-12-01, planning) Diagrams change through operations against a version
- [D17](decisions/D17-new-nodes-are-placed-by-elk-with-existing-nodes.md) (2026-12-01, planning) New nodes are placed by ELK with existing nodes pinned
- [D18](decisions/D18-rename-the-server-and-web-packages-to-scaffold.md) (2026-12-01) Rename the server and web packages to scaffold-server and scaffold-web, and env vars to SCAFFOLD_
- [D19](decisions/D19-the-automated-build-loop-merges-its-own-prs.md) (2026-12-01) The automated build loop merges its own PRs
- [D20](decisions/D20-the-loop-runs-in-a-sandbox-container.md) (2026-12-01) The loop runs in a sandbox container
- [D21](decisions/D21-database-typing-across-modules-db-d-extends.md) (2026-12-01, PLAT-1) Database typing across modules: Db<D extends PlatformDB = PlatformDB>
- [D22](decisions/D22-platform-entities-reach-module-data-through-ports.md) (2026-12-01, PLAT-2) Platform entities reach module data through ports, and the logger takes any module's executor
- [D23](decisions/D23-no-platform-baseline-migration-the-tasker-module.md) (2026-12-01, PLAT-3, settles Q2) No platform baseline migration; the tasker module is always loaded
- [D24](decisions/D24-how-the-module-contract-fills-in-what-platform-md.md) (2026-12-01, PLAT-3) How the module contract fills in what platform.md §3 left open
- [D25](decisions/D25-the-composed-migrator-runs-in-ordered-passes-and.md) (2026-12-01, PLAT-3 review) The composed migrator runs in ordered passes and tolerates migrations of modules it didn't load
- [D26](decisions/D26-the-mcp-instructions-preamble-is-two-existing.md) (2026-12-02, PLAT-6) The MCP instructions preamble is two existing paragraphs moved to the front, word for word
- [D27](decisions/D27-the-link-registry-per-scheme-batches-stable-and.md) (2026-12-02, PLAT-5) The link registry: per-scheme batches, stable and readable forms, and the executor last
- [D28](decisions/D28-activity-subjects-a-uri-column-filled-by-a-logger.md) (2026-12-02, PLAT-4; numbered D28 because PLAT-6 took D26 and PLAT-5 D27) Activity subjects: a URI column, filled by a logger default, matched with like through a per-dialect index
- [D29](decisions/D29-a-migration-pass-is-one-transaction-on-both.md) (2026-12-02, PLAT-9) A migration pass is one transaction on both dialects; SQLite migrations can't turn foreign keys off
- [D30](decisions/D30-how-the-server-and-web-app-compose-modules.md) (2026-12-02, PLAT-7) How the server and web app compose modules
- [D31](decisions/D31-failure-handling-of-the-sqlite-migration-lock.md) (2026-12-02, PLAT-11) Failure handling of the SQLite migration lock, refining D29
- [D32](decisions/D32-activity-subjects-are-checked-where-they-are.md) (2026-12-02, PLAT-10) Activity subjects are checked where they are logged, and prefixes before they are matched
- [D33](decisions/D33-docs-as-a-module-and-collections.md) (2026-12-02, DOCS-1, settles Q6) Docs as a module, and collections
- [D34](decisions/D34-file-storage-where-the-data-dir-comes-from-and.md) (2026-12-02, DOCS-3) File storage: where the data dir comes from, and where the store lives
- [D35](decisions/D35-docs-their-links-and-kinds.md) (2026-12-02, DOCS-2) Docs, their links and kinds
- [D36](decisions/D36-assets.md) (2026-12-02, DOCS-4, settles Q4) Assets
- [D37](decisions/D37-reading-docs-by-outline-and-section-editing-one.md) (2026-12-02, DOCS-5) Reading docs by outline and section, editing one section, and search
- [D38](decisions/D38-attachments-and-ports-between-tasker-and-docs.md) (2026-12-02, DOCS-7) Attachments, and ports between Tasker and Docs
- [D39](decisions/D39-agent-uploads.md) (2026-12-02, DOCS-6) Agent uploads
- [D40](decisions/D40-one-mcp-server-scaffold-for-every-tool-with-a.md) (2026-12-02, DOCS-11; the person's decision) One MCP server, scaffold, for every tool, with a module filter (amended by D88)
- [D41](decisions/D41-the-web-app-s-docs-section-and-signed-content-urls.md) (2026-12-03, DOCS-8; the person's decision on signed URLs) The web app's Docs section and signed content URLs
- [D42](decisions/D42-the-web-editor-for-markdown-pages-and-uploads-from.md) (2026-12-03, DOCS-9; settles Q5 by its leaning) The web editor for markdown pages, and uploads from the web (amended by D98)
- [D43](decisions/D43-the-task-drawer-s-attachments.md) (2026-12-03, DOCS-10) The task drawer's attachments
- [D44](decisions/D44-evidence.md) (2026-12-03, TASKER-37) Evidence
- [D45](decisions/D45-the-task-drawer-s-evidence-section.md) (2026-12-03, TASKER-39) The task drawer's Evidence section
- [D46](decisions/D46-the-review-gate-and-process-settings.md) (2026-12-03, TASKER-38; settles Q7 by its leaning) The review gate and process settings
- [D47](decisions/D47-custom-prompts-and-async-mcp-registrations.md) (2026-12-03, TASKER-21) Custom prompts, and async MCP registrations
- [D48](decisions/D48-roles-and-persona-owners.md) (2026-12-03, TASKER-11) Roles and persona owners
- [D49](decisions/D49-editing-playbooks-outside-the-cli.md) (2026-12-03, TASKER-22) Editing playbooks outside the CLI
- [D50](decisions/D50-token-management-in-the-web-app.md) (2026-12-03, TASKER-7) Token management in the web app (amended by D95)
- [D51](decisions/D51-diagram-core-the-diagram-document-and-the-diagram.md) (2026-12-04, DIAG-1; settles Q3 by its leaning) diagram-core, the diagram document and the diagram doc kind
- [D52](decisions/D52-layout-placing-new-nodes-and-auto-arrange-with-elk.md) (2026-12-04, DIAG-3) Layout: placing new nodes and auto-arrange with ELK
- [D53](decisions/D53-diagram-operations-and-how-diagram-writes-through.md) (2026-12-04, DIAG-2) Diagram operations and how Diagram writes through Docs
- [D54](decisions/D54-diagram-web-the-read-only-canvas-in-the-web-app.md) (2026-12-04, DIAG-6) diagram-web: the read-only canvas in the web app
- [D55](decisions/D55-diagram-mcp-how-agents-read-and-write-diagrams.md) (2026-12-04, DIAG-4) diagram-mcp: how agents read and write diagrams
- [D56](decisions/D56-mermaid-import-and-export.md) (2026-12-04, DIAG-5) Mermaid import and export
- [D57](decisions/D57-diagrams-embedded-in-markdown.md) (2026-12-04, DIAG-8) Diagrams embedded in markdown
- [D58](decisions/D58-the-canvas-editor.md) (2026-12-04, DIAG-7; settles Q8 by its leaning) The canvas editor
- [D59](decisions/D59-collections-in-folders-through-folder-links.md) (2026-12-04, SCAFF-5, part 1 of SCAFF-2) Collections in folders, through folder:// links
- [D60](decisions/D60-one-space-tree-in-the-sidebar-no-docs-section.md) (2026-12-04, SCAFF-6, part 2 of SCAFF-2) One space tree in the sidebar; no Docs section
- [D61](decisions/D61-attachments-on-lists-milestones-and-list-links.md) (2026-12-05, SCAFF-9; extends D38 (2) and (3)) Attachments on lists (milestones), and list:// links
- [D62](decisions/D62-github-as-its-own-optional-module.md) (2026-12-09, GH-1) GitHub as its own module, reaching Tasker through links, needs and call-time services
- [D63](decisions/D63-the-github-connection-an-encrypted-instance-token.md) (2026-12-09, GH-1) The GitHub connection: one encrypted instance-wide token, admin-only, never over MCP
- [D64](decisions/D64-one-repo-per-space-shared-repos-allowed.md) (2026-12-09, GH-1) One repo per space; several spaces may share a repo
- [D65](decisions/D65-pull-requests-their-cache-and-links-to-tasks.md) (2026-12-09, GH-1) Pull requests: what is cached, and how they link to tasks
- [D66](decisions/D66-sync-by-polling-per-repo.md) (2026-12-09, GH-1) Sync by polling, per repo, incremental and rate-limit aware; webhooks wait for Q11
- [D67](decisions/D67-status-automation-as-the-github-persona.md) (2026-12-09, GH-1) Status automation: two process settings, off by default, run as the github persona under the evidence gate
- [D68](decisions/D68-github-pr-links-and-the-github-api-port.md) (2026-12-09, GH-1) github-pr:// links, and a fetch-based GitHubApi port
- [D69](decisions/D69-sandboxes-are-made-by-a-separate-host-launcher.md) (2026-12-10, RUN space) Sandboxes are made by a separate host launcher; RUN space; single user for now (amended by D89)
- [D70](decisions/D70-runners-pull-work-and-only-agents-use-judgment.md) (2026-12-10, RUN space) Runners pull work from scaffold; control flow is code, agents only build, review and decide
- [D71](decisions/D71-design-notes-stay-files-in-the-repo.md) (2026-12-10, RUN space) Design notes and decisions stay files in the repo, not Docs collections
- [D72](decisions/D72-the-runner-starts-agents-with-the-agent-sdk.md) (2026-12-16, RUN-1; settles Q12; confirmed by RUN-5, D81) The runner starts agents with the Agent SDK, logged in with the person's subscription
- [D73](decisions/D73-a-task-is-released-by-its-status.md) (2026-12-16, RUN-1; settles Q13) A task is released by its status: `todo` in a space assigned to the runner
- [D74](decisions/D74-runners-and-runs-are-their-own-module.md) (2026-12-16, RUN-1; settles Q14) Runners and runs are their own module, `runner`
- [D75](decisions/D75-merge-mode-the-runner-leaves-the-merge-to-the-person-by-default.md) (2026-12-16, RUN-1) Merge mode: by default the runner reviews but leaves the merge to the person
- [D76](decisions/D76-runner-settings-and-their-defaults.md) (2026-12-16, RUN-1) Runner settings and their defaults: build-loop.md's rules as code (amended by D91; D93 says what its `medium` runs)
- [D77](decisions/D77-runners-registration-heartbeats-and-released-work.md) (2026-12-16, RUN-3) Runners: owned by the actor that registered them, heartbeats without activity, online for 90 s, released work through Tasker's services
- [D78](decisions/D78-runs-stages-and-decisions-written-by-their-runner.md) (2026-12-16, RUN-4) Runs, stages and decisions: written by their runner, one open run per task and runner, logged in the task's history (amended by D80)
- [D79](decisions/D79-an-admin-removes-a-runner-not-while-it-has-open-runs.md) (2026-12-16, RUN-15) An admin removes a runner, freeing its name; not while it has open runs; no handover; registering doesn't check the actor's kind
- [D80](decisions/D80-an-admin-ends-a-lost-runner-s-open-run.md) (2026-12-16, RUN-16; amends D78 (1)) An admin ends a lost runner's open run: not while the runner is online, a running stage only when named, logged in the task's history
- [D81](decisions/D81-how-the-runner-walks-a-task.md) (2026-12-16, RUN-5; confirms D72 (4)) How the runner walks a task: agents write and commit, the runner pushes, reads, reviews and hands off; its state is its run's stages ((7) and (8) amended and replaced by D82)
- [D82](decisions/D82-decision-agents-where-the-runner-asks-and-how-it-acts.md) (2026-12-16, RUN-6; amends D81 (7) and (8)) Decision agents: where the runner asks, and how it acts on the reply (amended by D84)
- [D83](decisions/D83-sandbox-definitions-versioned-admin-written-read-by-all.md) (2026-12-16, RUN-9) Sandbox definitions: in the runner module, versioned, written by admins and read by anyone signed in; repos default to the spaces' repos; a runner reports the version it was made from (amended by D90)
- [D84](decisions/D84-the-runner-works-on-up-to-three-tasks-at-once.md) (2026-12-17, RUN-19; amends D82 (4)) The runner works on up to three tasks at once: a place per run, the overlapping-tasks decision before each task beside one being built, main-checkout commands one at a time (amended by D91)
- [D85](decisions/D85-budgets-per-run-and-per-task.md) (2026-12-17, RUN-12) Budgets per run and per task: in USD, set in the runner's settings, checked before each agent step, reported at registration; usage across sandboxes shown, not enforced
- [D86](decisions/D86-postgres-only.md) (2026-12-19, planning; the person's decision; settles Q10) Postgres only: SQLite support removed, the storage rule becomes Postgres, a one-time SQLite importer
- [D87](decisions/D87-always-authenticated-people-sign-in-everything-else-uses-tokens.md) (2026-12-19, planning; the person's decision) Always authenticated: people sign in to the web app with a session cookie, everything else uses tokens; no `none` mode
- [D88](decisions/D88-mcp-over-http-only.md) (2026-12-19, planning; the person's decision; amends D40) MCP over HTTP only: the stdio server and `upload_file` are removed
- [D89](decisions/D89-one-scaffold-cli-over-http.md) (2026-12-19, planning; the person's decision; amends D69 (1)) One `scaffold` CLI over HTTP: replaces `scaffold-admin` and the separate sandbox launcher
- [D90](decisions/D90-sandbox-apply-one-declarative-write-for-definitions.md) (2026-12-20, RUN-20; amends D83 (4), (5), (7)) `sandbox apply`: one declarative write for sandbox definitions (`PUT /api/sandboxes/:sandbox`); the file wins over edits made in the web app
- [D91](decisions/D91-the-runner-owns-the-full-check.md) (2026-12-20, RUN-22; amends D76 (5), D84 (7)) The runner owns the full check: build and follow-up agents run `check.mjs --quick`, the check stage runs the full check once per round, one check at a time (amended by D92)
- [D92](decisions/D92-one-test-run-at-a-time-on-the-test-database.md) (2026-12-21, PLAT-14; amends D91 (2)) One test run at a time on the test database: each package's vitest run holds a Postgres advisory lock, so the agents' quick checks and the runner's full check take turns
- [D93](decisions/D93-code-review-medium-runs-high-s-recipe.md) (2026-12-22, SCAFF-34; clarifies D76 (3)) `/code-review medium` runs high's recipe at medium reasoning effort; medium stays the first-review level, and each task gets one independent review, without the developer's self-review
- [D94](decisions/D94-write-tools-answer-compactly-by-default.md) (2026-12-22, SCAFF-22) Tasker's write tools answer compactly by default, over MCP only: `detail` stays the option's name, claim_task's compact answer adds the description and open checklist items, compact answers show the lease, and add_comment gets the option
- [D95](decisions/D95-cli-tokens-from-the-access-tokens-screen.md) (2026-12-22, PLAT-26; amends D50 (1)) A person makes a CLI token (a human token for themselves, their role or lower) on the Access tokens screen, `POST /api/tokens/cli`, for `scaffold login`
- [D96](decisions/D96-a-build-with-nothing-to-build-closes-its-run.md) (2026-12-23, RUN-29; uses D78's statuses) A build agent that finds the task done already answers `already_done`: the build stage `succeeded`, the run `closed`, the task in review with one short comment; no decision agent, check, review or hand-off
- [D97](decisions/D97-scaffold-login-through-the-browser.md) (2026-12-24, PLAT-22; extends D50 (1), D95) `scaffold login` gets its token approved in the browser, device-code style: `POST /api/cli-login/start` and `/poll` without a credential, approval by a signed-in person in the web app, the token issued to the CLI when it collects the approval and never stored
- [D98](decisions/D98-a-live-preview-markdown-editor-on-codemirror.md) (2026-12-29, DOCS-16; amends D42 (1)) The markdown page editor is one CodeMirror 6 pane with an Obsidian-style live preview, a source mode and a reading view, in place of the textarea beside its preview
- [D99](decisions/D99-delete-archived-docs-for-good.md) (2026-12-29, DOCS-13) An archived doc can be deleted for good by an admin, with its subtree, in one transaction; assets stay, attachments and embeds show as missing, the slug is freed
- [D100](decisions/D100-composite-pages-blocks-in-markdown.md) (2026-12-29, DOCS-15; extends D57, D98 (3)) Composite pages: a page stays markdown, and diagrams and task lists are blocks written in it, resolved for agents by a block registry in docs-core (designed, not built)
- [D101](decisions/D101-inline-mermaid-blocks-in-pages.md) (2026-12-31, DOCS-22; extends D100, D98 (3)) Inline Mermaid blocks in pages: a ```mermaid fence is drawn in the browser (lazily loaded `mermaid`, strict, no server parser; docs-core lists it in the outline); a Diagram doc stays the choice for diagrams people edit, link to by node or search

## Open questions

Settle each in the task named and record the answer in the question's file (and its line here).

- [Q1](decisions/Q1-rename-tasker-server-and-tasker-web-and-the-env.md) (decided 2026-12-01, see D18) Rename tasker-server and tasker-web, and the env var prefix?
- [Q2](decisions/Q2-should-platform-own-a-baseline-migration-platform.md) (decided 2026-12-01, see D23) Should platform own a baseline migration (platform/0000_baseline, creating actors, api_tokens, activity only if missing) so a module set...
- [Q3](decisions/Q3-diagram-mcp-tools-in-their-own-diagram-mcp-package.md) (decided 2026-12-04, see D51) Diagram MCP tools in their own diagram-mcp package or in docs-mcp?
- [Q4](decisions/Q4-generate-thumbnails-on-the-server-needs-an-image.md) (decided 2026-12-02, see D36) Generate thumbnails on the server (needs an image library such as sharp, a native dependency) or let the browser scale?
- [Q5](decisions/Q5-keep-a-textarea-with-preview-or-adopt-a-rich.md) (decided 2026-12-03, see D42) Keep a textarea with preview, or adopt a rich markdown editor (Milkdown, TipTap with markdown)?
- [Q6](decisions/Q6-should-a-collection-optionally-belong-to-a-tasker.md) (decided 2026-12-02, see D33) Should a collection optionally belong to a Tasker space, so a project's docs and tasks group together?
- [Q7](decisions/Q7-do-superseded-evidence-records-count-for-the.md) (decided 2026-12-03, see D46) Do superseded evidence records count for the review gate?
- [Q8](decisions/Q8-edge-routing-react-flow-s-built-in-smooth-step.md) (decided 2026-12-04, see D58) Edge routing: React Flow's built-in smooth-step edges, or ELK's orthogonal routes stored as points?
- [Q9](decisions/Q9-checking-a-diagram-against-the-code-flag-nodes.md) (later) Checking a diagram against the code: flag nodes whose file:// links no longer exist, or whose code changed a lot since the diagram was...
- [Q10](decisions/Q10-drop-sqlite-and-support-postgres-only.md) (decided 2026-12-19, see D86) Drop SQLite and support Postgres only?
- [Q11](decisions/Q11-a-github-webhook-receiver-as-a-third.md) (raised 2026-12-09, GH-1) Accept a GitHub webhook receiver as a third unauthenticated route?
- [Q12](decisions/Q12-how-the-runner-starts-agents.md) (decided 2026-12-16, see D72) How does the runner start agents, and how does the Claude login work per sandbox?
- [Q13](decisions/Q13-how-a-task-is-released-to-a-runner.md) (decided 2026-12-16, see D73) How is a task released to a runner?
- [Q14](decisions/Q14-where-runners-and-runs-live.md) (decided 2026-12-16, see D74) Where do runners, runs and stages live: a module or Tasker entities?
