# docs-core: notes for agents

The layout of `@scaffold/docs-core`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/docs-core/src/` (`@scaffold/docs-core`, Docs as a module; see [docs/suite/docs.md](docs/suite/docs.md)), laid out like tasker-core. It depends only on platform-core (plus marked, which `embeds.ts` and `blocks.ts` read markdown with, and yaml, which `tasks.block.ts` reads blocks with) at runtime and reaches Tasker's objects through `platform.links` and the ports in `needs.ts`, never by importing Tasker.

## Entities

`entities/<entity>/`: table, dto, shapes, repository, service, plus:
- `collection/`:
  - `collection-key.ts`.
  - `collection.repository.ts`: `resolve`, and `lock` (the collection's row: `update` for a doc delete, `share` for a create or move under a parent, before the parent is read; decisions.md D99 (4)).
  - `collection-folders.ts`: `CollectionFolders`, a collection's Tasker folder, checked and shown through `folder://` links, whose resolver gives the folder's space as `parent` and `archived`; changing the space takes it out of its folder; an archived folder shows as `folder: null` (decisions.md D59).
- `doc/`: the doc entity.
  - `doc.service.ts`: `DocService` (`svc.services.docs`): tree, read, create, update, archive, and `delete` (admin only, an archived doc and its subtree in one statement, `doc_deleted` per doc; decisions.md D99).
    - Page-owned docs (`owner_id`, docs.md §10.4): `createOwnedDoc` (`create_diagram` `page`: under the page, slug `<page>-<title>`, the embed appended in the same transaction, one `doc_created` entry); an owned doc can't be archived, moved or be a parent until `update_doc` `owner: null` detaches it; `delete` of an owned doc the page no longer embeds skips the archive rule and `requireAdmin`.
  - `doc-tree.ts`: positions, moves, cycles, `descendantsOf` (the subtree `delete` removes); `buildTree` leaves owned docs out.
  - `slug.ts`, `doc-link.ts`/`doc-uri.ts`.
  - `doc.links.ts`: the `doc://` resolver for collections and docs, registered on `docsModule.links`.
  - `doc-kind.ts`: the `DocKindRegistry` of kinds (`markdown.kind.ts`, `file.kind.ts`, plus kinds other modules supply as `DocsNeeds.kinds` in `needs.ts`); a kind's optional `fragments` checks the `#fragment` of links to its docs, and `validateContent` checks new content on save.
  - `markdown.kind.ts`: `createMarkdownKind(blocks)`: outline, sections, embeds, blocks (`#block=<id>` reads the section holding it) and `diagrams` (the docs the page owns, each `used` or not); `markdownKind` is it without block kinds.
  - `doc-kinds.ts`: `docKinds`, builds the kinds once per list for the container and for the `doc://` resolver, which `docsModule.linksWith` builds with them.
  - `doc-search.service.ts`: `search_docs`, `svc.services.docSearch`; a page also matches through its owned diagrams (their block kind's `searchText`), owned docs never alone; `doc-search.dto.ts` its answer (`DocSearchResult`, `DocSearchHit`), `doc-search.shapes.ts` its input (`searchDocsShape`).
  - `doc-content.port.ts`: `DocsContentPort`, Diagram's `DiagramDocsPort`: a doc read and a version-guarded content write on the caller's executor (decisions.md D53).
  - `doc-embeds.ts`: describes a page's embeds as get_doc's `embeds` (D57), with `owner` for an owned doc.
- `block/`: blocks in markdown pages (docs.md §10, decisions.md D100).
  - `block-kind.ts`: `BlockKind` (match by fence or `embedOf` a doc kind, parse, validate, batched resolve, describe, `searchText`), `BlockKindRegistry` (names, fence words and embedded doc kinds checked), `blockError`.
  - `block-kinds.ts`: `blockKinds`, Docs' `tasks` and `mermaid` kinds plus the kinds contributed as `DocsNeeds.blocks`, built once per list; `docKinds` builds the markdown kind with it (`createMarkdownKind`).
  - `tasks.block.ts`: `tasksBlockKind`, a ```` ```tasks ```` fence of YAML (one mapping of plain values: no anchors, aliases, tags or second documents): `query_tasks` filter keys or `ids`, plus `title` and `id`. Checked on save through the port (unknown keys, bad values; names aren't resolved), resolved as the reader (get_doc: at most `GET_DOC_TASKS`, 20, with `more` and a hint; `ids`' unknown refs under `missing`; a failing filter as the block's `error`); without the port, read as `unavailable`.
  - `mermaid.block.ts`: `mermaidBlockKind`, a ```` ```mermaid ```` fence drawn by the web (D101): `type` (`mermaidType`, the first word after front matter and `%%` comments) and `lines`, read from the text alone; never validated (no Mermaid parser on the server), no `searchText` (the page's text already matches).
  - `task-list.port.ts`: `TaskListPort` (`DocsNeeds.taskList`, Tasker's `TaskerTaskList`: `filterKeys`, `check`, `list(caller, query)`), `bindTaskList` (the container binds it to its scope's root, scope and platform services; the bound `TaskListAccess` reaches block kinds through `DocReadContext`/`DocWriteContext` and the block contexts).
  - `block.service.ts`: `BlockService` (`svc.services.blocks`), `resolve`: block text (`blocks: [{ kind, source }]`, each answered in order, a source that isn't one block of its kind as an error in place) or a page's stored blocks (`page`), with the tasks blocks' own `limit`; `POST /api/docs/blocks/resolve`, the web's read. `block.shapes.ts`: `resolveBlocksShape`.
  - `blocks.ts`: `findBlocks`, a page's registered fences and doc embeds found with marked's lexer (in lists and quotes too, never in code), each with its offset and line, parsed by its kind; a repeated embed's id gets `-2`, `-3`.
  - `embed-targets.ts`: `findPageBlocks` (embeds' target kinds looked up in one query, then `findBlocks`), `embedTargets`, `embedTarget`, `embedNames`/`embedsDoc` (whether a page's text embeds a doc).
  - `block-validate.ts`: `validateBlocks`, on save (`DocKind.validateContent`): only blocks the write adds or changes, ids unique per page, errors naming the block's line and section.
  - `block-read.ts`: `resolveBlocks` (one `resolve` per kind, errors kept in place), `blockDto` and `outlineBlock` for get_doc's `blocks` and outline lines. `BlockReadContext.page` is null for text resolved without a page.
  - `block.dto.ts`: `BlockDTO`, `OutlineBlockDTO`.
- `markdown/`: pure text functions (decisions.md D37).
  - `sections.ts`: headings, outline, one section read or replaced.
  - `search.ts`: search words, escaped `like`, snippets.
  - `embeds.ts`: `embeddedDocLinks`, the `![caption](doc://...)` a page embeds (D57).
- `asset/`: stored files; a `file` doc wraps one (decisions.md D36).
  - `media-type.ts` (sniffing), `image-size.ts`, `spool.ts`.
  - `asset.links.ts`: `asset://`.
  - `asset.port.ts`: `DocsAssetPort`, for Tasker.
  - `asset-filename.ts`: `assetFilename`, a file's name without its directory part.
  - `asset-limits.ts`: `MAX_INLINE_TEXT_BYTES` (what `create_asset` takes inline), `DEFAULT_MAX_UPLOAD_MB` and the largest file stored, from `SCAFFOLD_MAX_UPLOAD_MB`.
  - `asset-status.ts`: `ASSET_STATUSES`: `pending`, `ready`, `failed`.
  - `asset-uri.ts`: `ASSET_ID`, `assetUri`, `assetContentUrl`, `parseAssetLink`.
  - `asset-view.ts`: `toAssetDto`.
  - `pending-asset-settler.ts`: the `PendingAssetSettler` port `AssetRepository` takes, so a pending asset whose upload expired reads as `failed`; the upload entity implements it.
- `attachment/`: docs and assets attached to tasks and lists (decisions.md D38).
  - `attachment-subject.ts`: the subject kinds by scheme, `task` and `list` (D61).
  - `attachment.extensions.ts`: the enrichers Tasker's needs take.
  - `subject-activity.port.ts`: the `SubjectActivityPort` Tasker implements as `TaskerSubjectActivity` (`src/subject-activity.ts`, by scheme: `TaskActivityColumns`, `ListActivityColumns`).
  - `attachment-target.ts`: `storedTarget` (a stored link's doc or asset id) and the id a target reference names without looking it up, so `detach` finds a target that no longer resolves.
  - `attachment-view.ts`: `attachmentViews`, attachment rows as shown (readable link, kind, title, media type, content URL), read from Docs' own tables.
- `upload/`: one-time upload URLs for pending assets (`UploadService.requestUploads` and `complete`, the PUT; decisions.md D39).
  - `upload-expiry.ts`: `UploadExpiry`, the `PendingAssetSettler`: records expired uploads as they are read, logged `asset_upload_expired`.
  - `upload-secret.ts`: `newUploadSecret`, `hashUploadSecret` (sha256, the secret is never stored), `uploadSecretMatches`.
  - `upload-url.ts`: `UPLOAD_TTL_MINUTES`, `uploadPath` and the base URL upload links use (`SCAFFOLD_PUBLIC_URL`, else the request's origin).

## Blob store

`blob/`: file storage (docs.md §3).
- `blob-store.ts`: the `BlobStore` interface and `ByteRange` (HTTP's `Range: bytes=start-end`, `end` inclusive).
- `fs.blob-store.ts`: `FsBlobStore` (`<data dir>/blobs/ab/cd/<sha256>`); a put streams to a temporary file under `blobs/tmp/`, hashing as it writes, and renames it into place only when the hash matches.
- `memory.blob-store.ts`: `MemoryBlobStore`, for tests, same contract.
- `unconfigured.blob-store.ts`: `UnconfiguredBlobStore`, for a process whose data dir was refused: every call fails with `resolveDataDir`'s error.
- `blob-hash.ts`: `checkSha256` (lowercase hex only, since hashes become paths), `hashMismatch`, `rangeBounds`.
- `data-dir.ts`: `resolveDataDir`: `SCAFFOLD_DATA_DIR`, else `~/.scaffold/data` (`DEFAULT_DATA_DIR`); `/data` in Docker.

## Module

- `db/schema.ts`: `DocsDB extends PlatformDB`; `db/migrations/`: named `docs/NNNN_name` (`0007_doc_owner`: `docs.owner_id`).
- `shared/db.ts`.
- `container.ts`: `createDocsServices`.
- `module.ts`: `docsModule`; passes `docsRoot` to the container.
- `docs-root.ts`: `docsRoot(root)` adds Docs' root dependencies (the blob store) to the platform's `Root`, once per opened database (decisions.md D34).
