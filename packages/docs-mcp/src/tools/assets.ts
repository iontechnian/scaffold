import { createAssetShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

// Binary files are never sent inline: they go through upload URLs (request_upload, tools/uploads.ts).
export function registerAssetTools({ server, run }: McpContext) {
  server.registerTool(
    "create_asset",
    {
      title: "Store a text file",
      description:
        "Store a small text file (a log, test output, notes; up to 256 KB) as an asset and get its link, asset://ast_.... Use the link in a page (![name](asset://...) or [name](asset://...)), or place it in a collection's tree with create_doc and `asset`. Text only: binary files (screenshots, video, PDF) aren't sent inline; use request_upload (or upload_file when listed) for them.",
      inputSchema: { ...createAssetShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.assets.createFromText(a)),
  );
}
