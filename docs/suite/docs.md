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
