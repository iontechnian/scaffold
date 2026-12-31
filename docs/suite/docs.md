# Docs

**Status: built** (DOCS-1 to DOCS-10, 2026-12). The current layout is in `packages/docs-core/CLAUDE.md`, `packages/docs-mcp/CLAUDE.md` and `packages/scaffold-web/CLAUDE.md`; this note keeps the design and its reasons and isn't updated per task, so where it and the code disagree, the code and the package notes are right.

Docs stores markdown pages and files. It is a knowledge base on its own (collections of pages, like ClickUp Docs), the place files attached to tasks live, and the asset store that Evidence and Diagram build on. Tasks in the **DOCS** space built it. Vocabulary is in [README.md](README.md), and the shared layer it relies on is in [platform.md](platform.md).

## 1. Where the code lives

```
packages/docs-core/src/
  entities/
    collection/   collection.table.ts, .dto.ts, .shapes.ts, .repository.ts, .service.ts, index.ts
    doc/          doc.table.ts, doc.dto.ts, doc.shapes.ts, doc.repository.ts, doc.service.ts,
                  doc-kind.ts (the kind registry), markdown.kind.ts, file.kind.ts,
                  doc-tree.ts (positions, moves, cycles), slug.ts, doc-uri.ts, doc-link.ts,
                  doc.links.ts (the doc:// LinkResolver, for collections and docs), index.ts
    markdown/     sections.ts (heading outline, section by slug), embeds.ts (the doc:// links a page embeds), search.ts
    asset/        asset.table.ts, asset.dto.ts, asset.shapes.ts, asset.repository.ts, asset.service.ts,
                  media-type.ts (allowed types, sniffing), image-size.ts (dimensions from headers),
                  spool.ts (hash and hold a stream before it is stored), asset-limits.ts, asset-uri.ts,
                  asset.links.ts (the asset:// LinkResolver), asset.port.ts (AssetPort for Tasker), index.ts
    upload/       upload.table.ts, upload.dto.ts, upload.shapes.ts, upload.repository.ts, upload.service.ts,
                  upload-secret.ts (one-time secrets and their hashes), upload-url.ts (URLs, SCAFFOLD_PUBLIC_URL, curl), index.ts
    attachment/   attachment.table.ts, .dto.ts, .shapes.ts, .repository.ts, .service.ts,
                  attachment-target.ts (targets by stable link), attachment-view.ts (rows as shown),
                  attachment.extensions.ts (enrichers for Tasker: attachments on get_task, attachment_count),
                  subject-activity.port.ts (SubjectActivityPort, implemented by Tasker), index.ts
  blob/           blob-store.ts (interface), fs.blob-store.ts, memory.blob-store.ts, data-dir.ts (SCAFFOLD_DATA_DIR),
                  blob-hash.ts (hash and range checks), unconfigured.blob-store.ts (fails every call: no data dir)
  docs-root.ts    DocsRoot: the platform's root plus the blob store, created once per opened database
  db/migrations/  docs/0001_collections, docs/0002_docs, docs/0003_assets, docs/0004_uploads, docs/0005_attachments
  needs.ts        DocsNeeds: what other modules supply (doc kinds, the SubjectActivityPort)
  container.ts    createDocsServices(root, scope, platform, needs)
  module.ts       docsModule: ScaffoldModule
packages/docs-mcp/src/tools/  collections.ts, docs.ts, assets.ts, uploads.ts, attachments.ts; instructions.ts
scaffold-server/src/routes/   collections.ts, doc.ts, assets.ts, uploads.ts, attachments.ts (docs.ts is the module's route group)
scaffold-web/src/
  api/            collections.ts, docs.ts, doc-search.ts, assets.ts, attachments.ts
  components/docs/  DocsMain.tsx, DocsHome.tsx, CollectionHome.tsx, DocTree.tsx, DocView.tsx, MarkdownPage.tsx,
                    AssetPage.tsx, AssetView.tsx, ..., editor/ (DocEditor.tsx, MarkdownInput.tsx, ...)
  components/UploadList.tsx (uploads in progress; upload-files.ts sends them)
  components/task-drawer/Attachments.tsx, task-drawer/attachments/
  styles/docs.css, styles/doc-editor.css, styles/attachments.css
```

## 2. Data model

All text and integer columns, ISO timestamps as text, JSON as text.

**collections**: `id` (`col_`), `key` (lowercase, 2 to 20 characters, unique, used in URIs: `arch`; never changes), `name`, `description` (what the collection is for, read by agents like a space description), `space` (optional: the Tasker space it belongs to, stored as its stable link `space://spc_...` and shown as `space://KEY`; decisions.md D33), `folder` (optional: a Tasker folder of that space it sits in, beside the space's lists, stored as `folder://fol_...` and shown as `folder://KEY/Folder name`; null in the DTO while the folder is archived or gone, so the collection shows at the space's root; changing the space takes it out of its folder; decisions.md D59), `created_by`, `created_at`, `updated_at`, `archived_at`.

**docs**: `id` (`doc_`), `collection_id`, `parent_id` (null for top level; pages nest like ClickUp's), `position` (integer, sparse like task positions), `slug` (unique within the collection), `kind` (`markdown` | `file` | `diagram`), `title`, `content` (text: markdown for pages, JSON for diagrams, null for files), `asset_id` (for `file` docs), `version` (integer, optimistic lock as on tasks), `created_by`, `updated_by`, `created_at`, `updated_at`, `archived_at`.

- **Slugs** come from the title on creation and don't change on rename, so `doc://arch/system-overview` keeps working. `update_doc` can change a slug explicitly; the old slug is not kept (no redirects in the first version). A slug is lowercase letters and digits joined by hyphens (never `_`, so it can't look like an id), unique in its collection including archived docs; a clash on a generated slug adds `-2`, `-3`, ...
- **Links** (D35): `doc://arch/system-overview` is a doc's readable form, `doc://arch/doc_...` its stable form (stored, and logged as its activity subject, inside the collection's prefix `doc://arch/`); `doc://doc_...` is accepted too. A doc never moves to another collection.
- **No version history** (decided). Content is overwritten in place; the activity entry records that the content changed and its new length, not the text.
- **Kinds are a registry.** A kind declares how to validate content, what `get_doc` returns for it, and which viewer the web app opens. Docs registers `markdown` and `file`. diagram-core registers `diagram` through the module's `needs` (Q3, decided in D51), so docs-core never imports diagram code. A kind may also check the `#fragment`s of links to its docs (`DocKind.fragments`: markdown's headings, a diagram's `#node=`/`#edge=`).

**assets**: `id` (`ast_`), `sha256`, `size_bytes`, `media_type`, `filename` (as uploaded), `title` (optional), `width`, `height` (images, when known), `duration_ms` (video, when known), `status` (`pending` | `ready` | `failed`; `sha256` and `size_bytes` are null until ready; `failed` is a pending asset whose upload URL expired unused, recorded when it is next read), `created_by`, `created_at`. The bytes live in the blob store under their hash. Two assets may share one hash; the blob is stored once.

**uploads**: `id` (`upl_`), `token_hash` (sha256 of the one-time secret, like API tokens), `asset_id`, `max_bytes`, `media_type` (expected), `expires_at`, `completed_at`, `created_by`, `via` (who requested it, to whom the PUT is attributed), `created_at`.

**attachments**: `id` (`att_`), `subject` (a URI: `task://TASKER-12` stored as the task's id URI `task://tsk_...` so renaming a space key doesn't break it, see §7), `target` (`doc://...` or `asset://...`, stored by id the same way), `note` (optional), `position`, `created_by`, `created_at`. Unique on (subject, target).

## 3. The blob store

```ts
interface BlobStore {
  put(sha256: string, body: AsyncIterable<Uint8Array>): Promise<void>;   // idempotent
  get(sha256: string, range?: { start: number; end?: number }): Promise<ReadableStream | null>;
  has(sha256: string): Promise<boolean>;
}
```

- **Files never go in the database.** The database holds metadata and the hash; this keeps SQL dialect-neutral and the database small.
- `FsBlobStore` stores `<SCAFFOLD_DATA_DIR>/blobs/ab/cd/<sha256>`. The data dir defaults to `~/.scaffold/data` (`/data`, the image's volume, in Docker), since scaffold became Postgres only and there is no database file to sit beside (instance.md §1, decisions.md D86; before, it was the SQLite file's directory, D34). `~` and `~/...` are expanded to the home directory; `~name` is refused.
- Writes go to a temporary file (`blobs/tmp/`, one per put), are hashed while streaming (every byte of every chunk written), flushed, and renamed into place only if the hash matches; the directory entries the put changed are then flushed too (not on Windows, which can't fsync a directory), so a blob whose `put` resolved survives a crash; a mismatch is a `VALIDATION` error naming both hashes. A partial upload never becomes visible, and concurrent puts of the same hash are safe (identical content, so the last rename changes nothing). A put of a hash already stored still reads and checks the body.
- `get`'s range is HTTP's: `start` and `end` are byte offsets, `end` inclusive and clamped to the last byte; a `start` past the end gives an empty stream (the HTTP layer answers 416 from the asset's size).
- The store is one of Docs' root dependencies (`DocsRoot.blobs`, `docs-root.ts`), created once per opened database and shared by every scope. Every process that opens the docs module (the server, its host commands, the tests) gets an `FsBlobStore` on the data dir; a data dir that can't be resolved (`~name`) gives an `UnconfiguredBlobStore`, so only a file operation fails, with that error. The tests' data dir is a temp dir (the root `vitest.config.mjs` sets `SCAFFOLD_DATA_DIR`). (The in-memory SQLite database that got a `MemoryBlobStore` by default went with SQLite, D86.)
- `MemoryBlobStore` is for tests. Both stores pass one contract suite (`docs-core/test/blob-store.contract.ts`). An S3-compatible store is a later implementation of the same interface (idea, not planned).
- Garbage collection of blobs no asset references is a later admin command, not automatic.

## 4. Agent uploads

The hard part. An agent's screenshot is a file on its machine. Sending it as base64 inside an MCP tool call costs tokens proportional to the file size and hits message limits, so Docs never asks for that. Two paths, in the order agents should prefer them (a third, `upload_file`, which read a path on the agent's machine through a stdio server, went with stdio in PLAT-18, D88):

1. **Upload URL** (works for every agent that can run a shell command). `request_upload` takes `filename`, `media_type` and optionally `size_bytes`, `title` and up to 20 files in one call. It creates a `pending` asset per file and returns, for each, the `asset://` URI, a one-time upload URL that expires in 15 minutes, and a ready-to-run command:

   ```
   curl -sS --fail-with-body -X PUT --data-binary @shot-before.png -H 'Content-Type: image/png' 'https://host/api/uploads/upl_...?t=<secret>'
   ```

   The PUT needs no bearer token (the URL's secret is the credential, valid once), streams into the blob store, fills in size, hash and image dimensions, and marks the asset `ready`. The agent can use the `asset://` URI in evidence or a page immediately; anything shown before the upload completes shows "uploading". The URL's host is `SCAFFOLD_PUBLIC_URL` when set (behind a proxy), else the origin the agent reached `/mcp` at. A PUT that fails (wrong type, too large, cut off) uses nothing up, so the same command can be rerun until the URL expires; once a PUT succeeds the URL is used up (CONFLICT, naming the asset). The Content-Type header is not trusted: the type given to `request_upload` is what the bytes are checked against. A pending asset whose URL expires unused becomes `failed` when it is next read (no background job), logged as `asset_upload_expired` for the requester. The command is for a POSIX shell (bash or sh; on Windows, Git Bash or WSL), with the filename and URL single-quoted. Requesting logs `asset_created` per file, the PUT `asset_uploaded`, both as the requester (decisions.md D39).
2. **Inline text** for small text files (logs, test output up to 256 KB): `create_asset` with `text` content. Binary content is never accepted inline.

Limits: `SCAFFOLD_MAX_UPLOAD_MB` (default 100). Allowed media types: images (png, jpeg, gif, webp, svg), video (mp4, webm), pdf, plain text, json, markdown. SVG is served with a restrictive `Content-Security-Policy` and as an attachment download unless shown in an `<img>`, to avoid script injection. The server sniffs the first bytes and rejects a mismatch with the declared type, with a hint naming the detected type.

The web app uploads through the same upload URL flow, so there is one code path.

## 5. Reading and writing docs (MCP)

Agents read docs much more than they write them, and pages can be long, so reading is designed around not loading whole documents.

| Tool | Does |
| --- | --- |
| `list_docs` | Collections with descriptions, or one collection's tree: titles, slugs, kinds, child counts. No content. |
| `search_docs` | Case-insensitive search over titles and markdown content (`lower(...) like`, dialect-neutral; every word must match), optionally in one collection, archived docs left out unless asked. Returns the doc, the matching section (with a `#section` link `get_doc` reads) and a short snippet (decisions.md D37). |
| `get_doc` | One doc. For markdown: by default the outline (headings with their section slugs and sizes) plus the content if at most 8,000 characters; `section` (or a link's `#section`) returns one section by heading slug, subsections included; `full: true` returns everything (decisions.md D37). For files: metadata and the content URL. For diagrams: see diagram.md. |
| `create_doc` | A markdown page (or a file doc around an existing asset) in a collection, optionally under a parent. |
| `update_doc` | Title, slug, parent, position, archive; content by `content` (replace), `append`, or `section` + `section_content` (replace one section, heading included, as `get_doc` returned it). Takes `expected_version`. |
| `delete_doc` | Deletes an **archived** doc and its whole subtree for good, in one transaction (admin only; a doc that isn't archived is VALIDATION). A file doc's asset stays (§3); attachments and embeds of a deleted doc stay and show as missing (§7), and its slug is free again. Logs `doc_deleted` per deleted doc. Takes `expected_version`; also `DELETE /api/docs/:id?expected_version=N` (decisions.md D99). |
| `create_collection` | Key, name, description. |
| `request_upload`, `create_asset` | See §4. |
| `attach` / `detach` | See §7. |

Docs are also MCP resources (`doc://collection/slug`), like `task://REF`, so clients can attach them as context.

Markdown embeds assets with ordinary markdown: `![Login page](asset://ast_...)`. The web view rewrites `asset://` to the content URL, and links to other tools' URIs render as links.

## 6. HTTP

`GET /api/assets/:id/content` serves the bytes with the stored media type, `ETag` (the hash), long cache headers and HTTP range support so video can seek. `GET /api/assets/:id/thumbnail?w=` is an idea for later; the browser scales images (decisions.md D36, settling Q4). `GET /api/assets/:id` returns the metadata. `POST /api/uploads` requests upload URLs like `request_upload` (for the web app). `PUT /api/uploads/:id?t=` takes an upload (§4) and sits outside the bearer-token middleware: the auth middleware (`scaffold-server/src/auth.ts`) lets exactly `PUT /api/uploads/upl_...` through, on the server's base handle, and the upload service checks the secret and attributes the upload to its requester. Everything else follows the existing routes: JSON bodies validated against the shared shapes, `c.get("svc")`.

**Signed content URLs** (DOCS-8, decisions.md D41): the web app loads content in `<img>` and `<video>`, which can't send the bearer token, so every `content_url` in an `/api` response carries `?t=<expiry>.<hmac>` (valid for about an hour, signed with a key the server keeps in `<data dir>/content-url.key`), and the auth middleware lets a GET or HEAD of `/api/assets/ast_.../content` with a valid, unexpired signature for that asset through without a token. Reading the doc or asset again gives a fresh URL. MCP keeps the plain path. `GET /api/assets?ids=ast_a,ast_b` reads several assets' metadata (and signed URLs) at once, for the assets a page embeds.

## 7. Attachments

An attachment links a subject to a doc or asset. Subjects are tasks and, since SCAFF-9, lists (milestones, `list://KEY/List name`); the table takes any URI, and the kinds Docs accepts are listed in `attachment/attachment-subject.ts`. Built in DOCS-7 (decisions.md D38); lists in decisions.md D61.

- `attach` takes `subject` (`TASKER-12` or `task://TASKER-12`, or a list's `list://KEY/List name` or `list://lst_...`), `target` (a doc link in any form Docs accepts, an asset link, or `request_upload` first and then the asset link) and an optional `note`, and returns the attachment. Attaching the same target twice is CONFLICT, and a task or list has at most 500 attachments (VALIDATION; the most `order` can list); a missing task, list or target is NOT_FOUND, another subject scheme, a collection or a `#section` VALIDATION, each with a hint. New attachments go last; `PUT /api/attachments/order` reorders them.
- References are stored by stable id (`task://tsk_...`, `doc://arch/doc_...`, `asset://ast_...`, decisions.md D35) and shown in their readable form. Docs turns `task://TASKER-12` into an id through the platform link registry, not by importing Tasker; targets are Docs' own and resolve through its repositories.
- `get_task` shows `attachments` (id, readable `uri`, `kind`: the doc's kind or `asset`, and for a target that no longer exists `missing: true` with `kind` `doc`, `asset` or `unknown`, `title`, `media_type` and `content_url` for files, `note`, `position`, creator) through Docs' detail enricher, and summaries (`query_tasks`, boards) show `attachment_count` when a task has any. Docs' enrichers match Tasker's interfaces structurally and the server passes them in through `TaskerNeeds` (platform.md §3).
- Attach and detach log one entry each, about the target (`subject` is its stable link, so `get_activity` with `doc://arch/` or the asset's link finds it), placed in the subject's history through `DocsNeeds.subjectActivity` (Tasker's `TaskerSubjectActivity` fills a task's `task_id` and `space_id`, a list's `space_id`), so `get_task`'s recent activity shows it too. A reorder is logged under the subject's link.
- Detaching an asset doesn't delete it; it may be used elsewhere. A target that no longer resolves is still detached by any id form of its link (`ast_...`, `doc_...`, `doc://KEY/doc_...`) or by the stored link.
- HTTP: `GET /api/attachments?subject=`, `POST /api/attachments`, `DELETE /api/attachments?subject=&target=` and `PUT /api/attachments/order` (`{ subject, order: [att_...] }`, every attachment once). MCP has `attach`, `detach` and `list_attachments` (for a list, which has no read of its own); `get_task` lists a task's.

## 8. Web UI

Built in DOCS-8 (decisions.md D41): the Docs section in `scaffold-web/src/components/docs/` (`DocsNav` and `DocTree` in the sidebar, `DocsMain`, `DocView`, `MarkdownPage`, `AssetView` (reusable for attachments), `TextPreview`, `CollectionHome`, `DocsHome`, `DocsDialogs`, `tree-drop.ts`), `api/collections.ts`, `api/docs.ts`, `api/assets.ts`, `hooks/useAssetEmbeds.ts` (embedded assets in any rendered markdown) and `styles/docs.css`. The editor and uploads from the web are DOCS-9 (decisions.md D42): `components/docs/editor/` (`DocEditor`, `MarkdownInput`, `ConflictPanel`, `DiffView`, `KeptText`, `drafts.ts`, `line-diff.ts`, `markdown-insert.ts`; since DOCS-16, D98, `LiveEditor` and the live preview's pieces in `editor/live/`), with the upload pieces kept reusable: `api/uploads.ts`, `upload-files.ts`, `hooks/useUploads.ts` and `components/UploadList.tsx`. The task drawer's attachments are DOCS-10 (decisions.md D43): `components/task-drawer/Attachments.tsx` with its pieces in `components/task-drawer/attachments/` (`AttachmentRow`, `DocPicker`, `AssetPreview`), `task-attachments/` (outside React: `attachment-uploads.ts`, one upload tracker per task and upload-then-attach; `attachment-order.ts`, moves by id; `attachment-reorder.ts`, the order shown while reorders are saved; `attachment-display.ts`, thumbnails, icons and names), `hooks/useAttachmentOrder.ts`, `hooks/useFileDrop.ts` (the drawer's drop zone, with `draggedFiles`), `api/attachments.ts`, `api/doc-search.ts` and `styles/attachments.css`.


- **Collections in their spaces' trees** in the sidebar (SCAFF-6, decisions.md D60; before it a separate Docs section): an open collection shows its page tree under its row (drag to reorder and nest); collections with no space sit in a "No space" group, and All docs lists every collection, with an "Archived collections" toggle below that lists the archived ones, each with where it returns and Restore (SCAFF-12). Selecting a page opens it; a file doc opens a viewer (image, video player, PDF in the browser's viewer, text).
- **Markdown view and editor**: the existing `marked` renderer for viewing. Editing is one CodeMirror 6 pane with an Obsidian-style live preview (DOCS-16, decisions.md D98, amending D42 (1)): markdown renders in place and its syntax shows only on the cursor's line. Images, embeds and tables are drawn by the same renderer, and task checkboxes can be clicked. A switch gives source mode (the plain markdown) and a reading view. The text is never re-serialized, so pages keep their bytes. The editor is a lazily loaded chunk. Pasting, dropping or picking a file uploads it and inserts `![name](asset://...)`, with a placeholder while it uploads. Saves use `expected_version`; a conflict shows what the other person changed and lets the person load their version while keeping their own text to copy, rather than overwriting someone else's edit.
- **Task drawer**: an Attachments section listing attachments with thumbnails for images and notes, an upload button and a drop zone (the whole drawer) that upload and attach in one step, a picker to attach an existing doc, drag (or Alt+Up/Down) to reorder, and remove. Files attached directly open over the drawer; docs open in Docs.
- **Links**: `doc://`, `asset://` and `task://` URIs anywhere in markdown (task descriptions, comments, pages) render as links using the scheme table from platform.md §5.

## 9. Testing

Unit tests per service on a Postgres schema of their own (`testDatabaseUrl()`, D86), with files in the tests' temp data dir; `FsBlobStore` tests on a temporary directory (hash mismatch, partial write, concurrent puts of the same hash). An end-to-end server test does `request_upload`, the PUT with `fetch`, then reads the content back. The MCP smoke test gains a docs section.

## 10. Composite pages: blocks in markdown (design, DOCS-15)

**Status: the registry, parsing, validation and `get_doc`'s blocks are built (DOCS-17), page-owned diagrams with the diagram kind (DOCS-18), the tasks kind with `TaskListPort` and the resolve route (DOCS-19), and the web's rendering and editing (§10.5): diagram sections (DOCS-20) and task-list sections (DOCS-21)** (DOCS-15, decisions.md D100; §10.6). A page can hold more than prose: a diagram drawn for it, or a live list of tasks. It still **stays markdown**. Plain markdown is the "markdown section", and every other kind of section is a **block** written in the markdown text. So `get_doc`'s outline and sections, `search_docs`, `update_doc`'s section edits, conflict diffs and the raw text all keep working, and a new block kind later is a registration, not a new storage format. Two kinds come first: **diagram** (a diagram the page owns) and **tasks** (a list of tasks from a filter or explicit refs). The rule that shapes everything below: an agent reading a page sees what a block **contains**, not only the syntax it was written in.

### 10.1 Syntax

A **tasks block** is a fenced code block whose info string is `tasks`. Its body is a YAML mapping:

````
```tasks
space: DOCS
status: [todo, in_progress]
tags: [editor]
limit: 20
```

```tasks
ids: [DOCS-12, DOCS-14]
title: Follow-ups
```
````

- **Filter keys mirror `query_tasks`** (Tasker's `queryTasksShape`), so an agent writes what it already knows: `space`, `list`, `folder`, `status`, `tags`, `assignee` (`me` is the reader, so one page shows each person their own), `priority`, `parent`, `text`, `view` (a saved view to start from, other keys overriding it, as in `query_tasks`), `fields`, `ready_only`, `include_closed`, `due_before`, `updated_since`, `sort` and `limit` (default 20, at most 200). Left out: `offset` (a page shows the first `limit`) and `include_archived`.
- **`ids`** lists tasks by ref, shown in that order (at most 200). It can't be mixed with filter keys.
- **Presentation keys** belong to the block, not the filter: `title` (a caption over the list) and `id` (see links below). These are the only ones for now, and more can be added the same way.
- The body is parsed with the `yaml` package (a docs-core dependency, ISC, no dependencies of its own) as one mapping of plain values. Anchors, aliases, tags and multiple documents are refused. Each value is checked against the key's type in Tasker's shape.
- **Validated on save.** On `create_doc` and on every `update_doc` that changes the content, an unknown key, a bad value, `ids` mixed with filters or a body that isn't a mapping is a `VALIDATION` error. The error names the block (its section and its line) and the hint lists the valid keys. Names (`space`, `list`, `view`, a ref in `ids`) are **not** resolved on save, because spaces and lists get renamed and a page shouldn't become unsaveable when they do. A name that doesn't resolve shows as the block's `error` when the page is read.
- Only blocks the write **adds or changes** are validated (compared by text with the stored content's blocks). A page saved before blocks existed, or with a block that no longer validates, can still be edited elsewhere, and its bad block reads as an `error`.
- Only registered info strings make blocks. ` ```ts ` stays code. To show the syntax itself on a page, wrap the example in a longer fence (four backticks), as above. The inner fence is then content, not a block.

A **diagram block** is the embed that already exists (D57): `![Caption](doc://arch/doc_...)`, optionally with `#node=`/`#edge=`. A block is a diagram block when its target is a diagram, whoever owns it. The page's own diagrams (§10.4) are found by their owner, not by special syntax. So the editor, old embeds of standalone diagrams, and task descriptions and comments that embed diagrams all share one renderer and one reader. The editor inserts the stable link (`doc_...`), so renaming the diagram's slug doesn't break it.

**Links to a block:** `doc://arch/page#block=<id>`. A block's id is always read from the page's text, so `DocKind.fragments`, which is synchronous and gets only the stored content, can resolve it without reading the database:

- **A tasks block's id is its `id` key.** A block without one has no id and can't be linked. It still shows in the outline and in `blocks`, with `id: null`. The editor's Insert form always writes an `id`.
- **A diagram block's id is its link target as written**: `doc_...` for the stable link the editor inserts, or the slug when an agent wrote `doc://arch/system-overview`. Agents are told to write the stable link, since a slug-form id breaks when the diagram's slug changes.
- **The same diagram embedded twice**: the second embed's id gets `-2`, the third's `-3`, in page order. Only repeated embeds are numbered, so inserting another block above doesn't renumber anything else.
- **Ids are unique per page**, checked on save over all the page's blocks: a tasks `id` used twice, or equal to a diagram block's id, is `VALIDATION`, naming both blocks. An `id` must be a slug (lowercase letters, digits, hyphens), so it can't look like a `doc_` id.

The markdown kind's `fragments` resolves `#block=` through the registry, so the link registry can say whether the block still exists. `get_doc` with `#block=` returns the section that holds it.

### 10.2 The block registry (docs-core)

Block kinds are a registry like `DocKind`'s (§2), in `entities/block/` (`block-kind.ts`, the registry, `blocks.ts` to find blocks in markdown, `tasks.block.ts`, `task-list.port.ts`). A kind declares:

```ts
interface BlockKind {
  name: string;                         // "tasks", "diagram"
  match: { fence: string } | { embedOf: string };    // a fenced block's info string, or a doc:// embed of a doc kind
  description: string;                  // one line for agents and the server instructions
  parse(source: BlockSource): ParsedBlock;           // pure; a parse error is kept on the block, not thrown
  validate?(block: ParsedBlock, ctx: BlockWriteContext): Promise<void>;   // on save: VALIDATION with a hint
  resolve(blocks: ParsedBlock[], ctx: BlockReadContext): Promise<ResolvedBlock[]>;   // batched; must not write
  describe(block: ResolvedBlock): string;            // the one-line outline form
  fragments?(block: ParsedBlock): string[];          // the #block= ids it answers, read from the text alone (sync)
  searchText?(block: ResolvedBlock): string | null;  // text search_docs matches as part of the page (§10.3)
}
```

- `blocks.ts` finds blocks with marked's lexer, the parser D57's `embeddedDocLinks` and the web renderer already use. So a fence inside a list or a blockquote is a block too, and code spans and indented code never are. Each block keeps its offset, which places it in a section (`sectionAt`).
- **Who registers what.** docs-core owns the registry and the `tasks` kind. diagram-core contributes the `diagram` kind through `DocsNeeds.blocks`, as it contributes its doc kind (D51), so docs-core still never imports diagram code. Without diagram-core loaded, a diagram embed is still listed under `embeds` (D57).
- **Tasks need Tasker, which docs-core can't import.** `DocsNeeds.taskList` is a `TaskListPort` that Tasker implements, and the server's composition passes it in (`scaffold-server/src/modules.ts`), like `subjectActivity`:

  ```ts
  interface TaskListPort {
    /** The query shape's keys and a check of one block's values (VALIDATION with Tasker's hint). */
    check(filter: Record<string, unknown>): void;
    /** Runs it as the caller: their scope and role, `me` = them. Total plus the first `limit`, compact. */
    list(scope: Scope, query: TaskListQuery): Promise<{ total: number; tasks: TaskListItem[]; error?: ScaffoldErrorDTO }>;
  }
  ```

  The port is evaluated **with the caller's scope**. A member sees the tasks `query_tasks` would show them, and a block never reveals more than its reader may see. Tasker answers it with its own query service (`svc.services.tasks`), so a filter means exactly what it means in `query_tasks`, `view` included. Without the port (Tasker not loaded), tasks blocks are kept as text, not validated, and read as `{ unavailable: "Tasker isn't loaded" }`.
- **Resolution is batched per read.** All tasks blocks on a page are evaluated together (one `list` call each, run concurrently), and all diagram blocks in one query of the `docs` table. Large pages don't run one query per block in series.

### 10.3 What agents see

`get_doc` on a markdown page:

- **The outline lists each block under its section**, as a line beside the headings:

  ```
  ## Editor work            (#editor-work, 1,240 chars)
    [tasks: space DOCS, status todo|in_progress, tags editor: 7 tasks]
    [diagram: System overview (doc://arch/system-overview), 6 nodes, 7 edges]
  ```

  In the DTO each outline entry gets `blocks: [{ id, kind, summary }]` (the `describe` line).
- **A `blocks` array** for the blocks in what was returned: all of them with the default view (outline, plus content when short) or `full: true`, and only that section's with `section`. Each block has `id`, `kind`, `section` (its section slug, null before the first heading), `line`, and its resolved content:
  - **tasks**: `filter` (as written) or `ids`, `total`, and the first `limit` (at most 20 in `get_doc`, whatever the block's `limit`) tasks compact: `ref`, `title`, `status`, `assignees`. Then `more: true` with a hint to run `query_tasks` with the same filter. An `ids` block lists refs that don't resolve under `missing`. A filter that fails (an unknown space or view) gives `error` with Tasker's code, message and hint, not a failed `get_doc`.
  - **diagram**: `uri`, `title`, `owned` (whether this page owns it), node, edge and group counts, and the diagram's outline text (diagram.md §5) cut to 2,000 characters, with "read the rest with get_diagram" when cut. A `#node=` embed says which node it centres on. A missing target is `missing: true`, as in `embeds`.
- **`blocks: false`** skips resolution for cheap reads. The outline and `blocks` then show only what parsing knows (kind, id, section, filter or link) and no counts, tasks or diagram text. `embeds` (D57) stays, since it is the same links.
- **`diagrams`**: the diagrams this page owns (§10.4), each with `uri`, `title` and `used` (whether the text still embeds it). So an owned diagram whose embed was deleted shows as `used: false` and isn't lost.
- `get_doc` on the page's `#block=<id>` link returns the section holding that block.

**`search_docs`**: an owned diagram's node, edge and group labels and descriptions are searchable **as part of its page**. A hit reports the page, with the section holding the diagram's block as the matching section, a snippet from the diagram's text, and `block` (its id). An owned diagram whose embed was removed matches with section null. The SQL prefilter matches the diagram's JSON `content`, then the hit is confirmed in code against the block's `searchText`, so layout keys and coordinates never match. Every word must match within one text: the page (title and markdown) or one of its owned diagrams (with the page's title). A page and its diagram both matching is one hit, the page's own match first. Tasks blocks aren't searched (their content is other objects, and each reader sees different tasks). Standalone diagrams stay as they are, matched by title only.

**Writing.** Agents write blocks as markdown text with `update_doc` (`content`, `append` or a section edit; a block is ordinary text there). A page-owned diagram is created by `create_diagram` with `page` (the page's link; `collection` and `parent` then come from the page and can't be given). It returns, besides what it returns today, `embed`: the markdown to put in the page (`![Title](doc://arch/doc_...)`). It is edited with `edit_diagram`, like any diagram. Docs' and Diagram's server instructions get a line each: what blocks are, that `get_doc` resolves them, and how to add each kind.

### 10.4 Page-owned diagrams

- **Storage**: a new migration adds `docs.owner_id` (text, nullable, FK to `docs.id`), with an index on it. An owned diagram also has `parent_id` = its page, in the page's collection, so the subtree rules that already exist apply unchanged:
  - archiving the page hides it (archived ancestors hide their subtree, as in `list_docs` and `search_docs`);
  - restoring the page brings it back;
  - `delete_doc` deletes it with the page's subtree (D99).
  
  An owned diagram never gets an `archived_at` of its own.
- **Hidden from trees**: `list_docs`, the sidebar tree, child counts and moves leave out docs with an `owner_id`. They are listed on their page as `diagrams` instead. They are still docs: `get_doc`, `get_diagram`, `doc://` links, attachments and activity all work as for any diagram.
- **Refused on an owned diagram itself**: archive, move (parent, position) and `delete_doc` while the page still embeds it (the one exception is below). Each is `VALIDATION` with the hint "it belongs to doc://arch/page: archive or delete the page, or detach it with update_doc `owner: null`".
- **Refused as a parent**: `create_doc`, `create_diagram` and moves refuse an owned diagram as `parent`. This is `VALIDATION`, with a hint naming the owning page to put the doc under. Otherwise a doc could end up hidden under a hidden parent, and deleting an unused owned diagram would silently take it along. `update_doc` `owner: null` turns it into a standalone diagram under the page in the tree (logged). There is no way to make an existing diagram owned in the first version.
- **When the embed is removed from the text**, the diagram stays owned until the page is deleted, and `get_doc` lists it with `used: false`. An accidental edit (or an agent replacing the content without the embed) loses nothing, and putting the link back restores the block. The web editor lists unused diagrams under the page with "Insert" and "Delete". Deleting one is the only way an owned diagram goes alone. It is `delete_doc` (and `DELETE /api/docs/:id`) on an owned diagram the page no longer embeds:
  - It **skips both of D99's checks**: the archived-first rule (an owned diagram has no `archived_at` of its own) and `requireAdmin`. It is removing part of a page's content, so whoever may update the owning page may do it. Today that is any caller, member or admin, the same check `update_doc` makes on the page.
  - `delete_doc` on an owned diagram that is still embedded stays `VALIDATION`, with the hint "remove its embed from doc://arch/page first, or delete the page".
  - It is logged as `doc_deleted`.
  - It needs no subtree walk, since owned diagrams can't have children (above).
  - platform-core's **Roles** list (the `delete_doc` line) gets this exception in the same PR (DOCS-18).
- **Slugs**: generated as `<page slug>-<title slug>` (`auth-design-token-flow`), unique in the collection like any slug, so owned diagrams don't take the short names standalone docs want. When it is taken (a second diagram with the same title on the page, one detached earlier, or another doc), it gets `-2`, `-3`, ... like any generated slug (§2). So `create_diagram` with `page` never fails on a slug, and it takes no `slug` of its own. As with every slug, they don't change when the page's slug or the diagram's title changes.
- **Embedded elsewhere**: another page, a task or a comment can embed an owned diagram's link like any diagram. It is drawn as usual, and `get_doc`'s `embeds` adds `owner` (the owning page's link). Archiving the owning page doesn't change them. Embeds of an archived doc keep rendering and stay in `embeds`, as today (the link registry reads archived docs). Only deleting the page, which deletes the diagram, makes them `missing` (D99 (5)). Hiding embeds of archived docs would be a separate change for every kind, not part of this design.

### 10.5 Web: rendering and editing

- **Reading** (the `Markdown` renderer, everywhere it runs): a `tasks` fence becomes a placeholder `<div data-block="tasks">` holding the block's source, so the page reads sensibly before anything loads. `hooks/useBlocks.tsx` portals a `TaskListBlock` into it, the way `useDocEmbeds` draws diagrams (D57 (2)): a compact table (ref, title, status, assignees, priority) with the block's `title` and total, rows opening the task drawer, and "Open as a list" opening the board filtered the same way. Diagram blocks are D57's embeds unchanged. An owned one adds "Edit diagram". Each block sits in `EmbedBoundary`, so a failure falls back to the source.
- **Resolving**: the web asks the server to resolve block **text**, `POST /api/docs/blocks/resolve` (`{ blocks: [{ kind, source }] }`, the same service and DTO as `get_doc`'s `blocks`, with the caller's scope). So an unsaved draft in the editor renders the same as the saved page.
- **Refreshing**: a tasks block reloads when the app's live tick moves (`useLiveTick`, which polls the activity log and is bumped by any change, agents' included), as the board does, and when its source changes (debounced in the editor). Nothing polls per block.
- **Editing** (the live-preview editor, D98): two new `BlockWidgetSource`s on the `blockWidgets` facet D98 (3) set up for this. Off the cursor, a `tasks` fence is drawn as its `TaskListBlock` widget. With the cursor in it, its YAML shows with a one-line status under it ("7 tasks", or the validation error with its hint). An embed of an owned diagram is drawn by the existing embed widget, plus "Edit diagram", which opens the diagram editor (D58) over the page and returns to it.
- **Inserting**: the toolbar's Insert menu gets **Diagram** (`create_diagram` with `page` through `POST /api/diagrams`, then inserts the returned `embed` at the cursor as one undoable change) and **Task list** (a small form, space, list, status, tags, assignee, or refs, that writes the YAML with a fresh unique `id`; after that, the text is the source of truth). Save errors for a bad block come back as `VALIDATION` and show in the existing save error banner with the block's line.
- Source mode shows blocks as their text. The reading view renders them as above.
- **Mermaid** (D101): a ```` ```mermaid ```` fence is drawn as its diagram in the reading view and the live preview, by the `mermaid` library in the browser, loaded only on pages that have one; with the cursor in it, its source shows with the live diagram or Mermaid's error under it. The server only lists it in the outline.

### 10.6 Build order

- **DOCS-17** (built): the registry, parsing, validation on save, `get_doc`'s outline lines, `blocks`, `blocks: false` and `#block=`, with only a test kind. As built:
  - Only `match: { fence }` is matched. `embedOf` is in the interface but embeds become blocks in DOCS-18, which knows a target's doc kind.
  - The outline lists a block under the innermost section holding it; a block before the first heading is only in `blocks` (`section: null`), and `#block=` on it reads the page as a whole.
  - Two blocks sharing an id are refused only when one of them is new or changed, so an old page stays editable.
  - `DocKind.validateContent(content, previous, context)` is the save hook; markdown checks its blocks there. `DocReadContext` gained the doc's `id`, which `BlockReadContext.page` passes on.
- **DOCS-18** (built): page-owned diagrams (the migration, `create_diagram` `page`, the cascade and refusals, `diagrams`, the `diagram` block kind, `search_docs` over owned diagrams). As built:
  - `docs/0007_doc_owner` adds `owner_id` and `docs_owner_idx`. `DocService.createOwnedDoc` is what `create_diagram` `page` reaches through `DiagramDocCreator`; it also takes `embed: false` and the page's `expected_version`, and returns `embed`, `embedded`, `page` and `page_version` besides the doc. Its one activity entry is `doc_created` under the diagram's stable link ("added diagram X to page Y"), whose `changes` carry the page's version and length when the embed was appended. `POST /api/diagrams` is new (there was no create route before), with `create_diagram`'s body; get_doc's and the diagram's answers carry `owner` (the page's readable link) only when owned.
  - A repeated embed's number skips an id another block on the page already has (`doc://arch/flow` twice beside `doc://arch/flow-2` gives `flow`, `flow-3`, `flow-2`), since generated slugs end in `-2` too.
  - Embeds are matched by `match: { embedOf }`: `findPageBlocks` looks up the targets of a page's embeds (one query) before `findBlocks`, so only an embed of a diagram is a block. `fragments`, synchronous, gives every doc embed to the embed kind, so a `#block=` naming an embedded page's slug resolves too.
  - `searchText` is the block kind's, given the owned doc's stored content; the search adds the owned diagram's title to it and to the SQL prefilter, so a page also matches by its diagram's title. A hit found through a diagram carries `block` and `diagram` (its link).
  - A block's `describe` adds ", not owned by this page" for an embed of another page's or a standalone diagram; a `#node=` embed's content gives `node_label`, or `node_missing`.
- **DOCS-19** (built): tasks blocks (the `tasks` kind, `TaskListPort` and Tasker's side of it) and the resolve route. As built:
  - The port is `{ filterKeys, check(filter), list(caller, query) }`, `query` being `{ filter, limit }` or `{ ids }`; `caller` is the reader's root, scope and platform services, which Docs' container binds once per scope. Tasker's `TaskerTaskList` builds its services for that scope and runs `svc.services.taskLists` (`TaskListService`), so a filter is `queryTasks` as the reader. A failing filter throws Tasker's error, which becomes the block's `error`, rather than returning `error` beside the tasks.
  - At read time it also checks a filter's `status` values (a name in the space, in any space without one, or a category), since `query_tasks` matches an unknown status silently; an unknown space, list, folder or view fails in `queryTasks` itself. Names stay unresolved on save.
  - Docs owns the `tasks` kind and always registers it (`blockKinds` puts it first). Unknown keys are told apart from bad values: the kind checks keys against the port's `filterKeys`, then `check` runs the values through `queryTasksShape` minus `offset` and `include_archived`. A tasks item is `ref`, `title`, `status`, `status_category`, `assignees`, `priority`, plus `archived: true` for an archived task an `ids` block names (it stays listed, since the page names it; filters leave archived tasks out, as `query_tasks` does). The outline line puts the `title` in quotes (`tasks "UI work": space WEB, tags ui: 2 tasks`), followed by `(1 missing)` when refs don't resolve.
  - `get_doc` lists at most 20 tasks per block (`GET_DOC_TASKS`), with `more: true` and a hint when there are more. `POST /api/docs/blocks/resolve` (`svc.services.blocks`) takes `blocks: [{ kind, source }]` (each source read as one block of its kind; otherwise an error in place), or `page` alone for the page's stored blocks, and lists each block's own `limit`. `BlockReadContext.page` is null for text resolved without a page.
- **DOCS-20** (built): the web's diagram sections. As built:
  - An embed's caption has "Full screen" (the viewer and inspector over the window) and, for an owned diagram, "Edit diagram" (the editor over the page, saving through the ops route; closing waits for the save and asks before leaving unsaved edits) in place of "Open diagram". The embed shows what was saved at once.
  - The page editor's header has **Insert diagram** (a title, then `POST /api/diagrams` with `page` and `embed: false`, so the page's version is untouched; the embed goes in at the cursor as its own paragraph, one undoable change).
  - **Unused diagrams** is drawn under the page and under the editor (there checked against the draft), each with Insert (editor) and Delete (once the saved page no longer embeds it).
  - An owned diagram's own link opens its page at section `block=<doc id>`, a `#node=`/`#edge=` carried as `block=<doc id>:node=api`: the page scrolls to that embed and its diagram selects the node. A `block=<id>` section is matched by block id (or the doc's id or slug).
- **DOCS-21** (built): the web's task-list sections. As built:
  - The renderer leaves `<div data-tasks>` holding the whole fence (its YAML shown as code until drawn); `hooks/useTaskBlocks.tsx` portals `TaskListBlock` into it: title, count ("Showing 20 of 31 tasks", "2 tasks, 1 missing"), "Open as a list" (the board's list view with the same filters, only for filters the board can show: space, list, status, tags, assignee, priority, text, ready_only, include_closed; the space's key is taken from the refs listed, since a block may name its space by name or id), and a table like the list view's whose rows open the task drawer. Missing refs, a failing filter (its message and hint above the source) and Tasker not being loaded show in place.
  - Blocks are resolved by text through `POST /api/docs/blocks/resolve`, in one request for those not read yet, cached by text and a refresh counter that the live tick and the window's focus move (`task-block-refresh.ts`, outside React so the editor's widgets follow it too), and cleared on sign-in and sign-out. The Insert form writes `status`, `tags` and `priority` as lists, even of one, as `query_tasks` takes them.
  - In the live preview a tasks fence is a `BlockWidgetSource` (`live/task-blocks.ts`): drawn as its list off the cursor; with the cursor in it, its YAML with a one-line status under it (`TaskBlockStatus`, debounced). A `BlockWidgetSource` may now give a `revealed` widget for that line.
  - **Insert task list** in the editor's header: a title, then a filter (saved view, space, list, statuses, priorities, tags, assignee, closed tasks) or tasks picked by ref or title, written as the YAML with a fresh `id` (the title's slug, unique on the page) and put in at the cursor. The form only inserts: after that, the text is the source of truth.
- **DOCS-22** (built): Mermaid blocks (D101). As built:
  - `mermaid-markdown.ts` leaves `<div data-mermaid>` holding the fence's body (shown as code until drawn); `hooks/useMermaidBlocks.tsx` portals `MermaidDiagram` into each, kept by position so an edited block redraws in place. `mermaid-blocks.ts` loads the library with `import("mermaid")` on first use (`securityLevel: "strict"`), and caches drawings by source and theme; `MermaidDiagram` debounces a changed source (300 ms, the last drawing kept), shows Mermaid's message under the source for a bad diagram, and draws with `default` or `dark` by `prefers-color-scheme` (`hooks/useColorScheme.ts`), redrawing when it changes. A drawing gets an `aria-label` ("flowchart diagram") unless its source has an `accTitle`.
  - In the live preview a mermaid fence is a `BlockWidgetSource` (`live/mermaid-blocks.ts`), drawn by `MarkdownWidget` off the cursor and with `MermaidPreviewWidget` under the source while editing. `buildBlockWidgets` now tries every source registered for a node in turn (tasks and mermaid fences are both `FencedCode`), the first that answers drawing it.
  - docs-core's `mermaid` block kind (`mermaid.block.ts`, registered beside `tasks` in `blockKinds`): `type` and `lines` from the text, `mermaid: sequenceDiagram, 14 lines` in the outline, no validation and no `searchText`.
