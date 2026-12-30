# docs-mcp: notes for agents

The layout of `@scaffold/docs-mcp`. Claude Code loads this file when you work in this package; the rules for the whole repo are in the root `CLAUDE.md`.

`packages/docs-mcp/src/` (`@scaffold/docs-mcp`), laid out as in tasker-mcp; the server lists it after `taskerMcp` in `modules.ts`:
- `module.ts`: `docsMcp`.
- `context.ts`.
- `instructions.ts`: Docs' section.
- `tools/<entity>.ts`:
  - `collections.ts`: `create_collection`, `update_collection`.
  - `docs.ts`: `list_docs` (with `space`, one space's collections), `get_doc`, `create_doc`, `update_doc`, `delete_doc` (admin only, an archived doc and its subtree, D99).
  - `doc-search.ts`: `search_docs`.
  - `assets.ts`: `create_asset`.
  - `uploads.ts`: `request_upload`; agents upload with it and the PUT (there is no `upload_file`, D88).
  - `attachments.ts`: `attach`, `detach`, `list_attachments`.
- `resources/<name>.ts`: `doc.ts`, `doc://{collection}/{slug}`.

Docs' HTTP routes are grouped in `scaffold-server/src/routes/docs.ts`, one line per entity file:
- `collections.ts`.
- `doc-search.ts`: mounted before `doc.ts`, whose `/api/docs/:id` would take `search`.
- `doc-blocks.ts`: `POST /api/docs/blocks/resolve` (block text or a page's blocks resolved as the caller, `svc.services.blocks`), mounted before `doc.ts` too.
- `doc.ts`: docs, named so because `docs.ts` is the group.
- `assets.ts`: its content serving rules are in `scaffold-server/src/asset-content.ts`.
- `uploads.ts` and `attachments.ts`.
