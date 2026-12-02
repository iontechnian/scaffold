import { uploadFileShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

/**
 * `upload_file`: stores a file the server reads from its own disk. Registered only on a stdio
 * server (`docsMcpStdio`), which runs on the agent's machine; over HTTP the server can't see the
 * agent's files, so agents use request_upload there (docs.md §4).
 */
export function registerUploadFileTool({ server, run }: McpContext) {
  server.registerTool(
    "upload_file",
    {
      title: "Store a local file",
      description:
        "Store a file from this machine (a screenshot, video, PDF or log) as an asset by its path, and get its link, asset://ast_.... The MCP server reads the file itself, so nothing passes through this conversation. Prefer this to request_upload when it is available. Use the link in a page (![name](asset://...)) or place it in a collection with create_doc and `asset`.",
      inputSchema: { ...uploadFileShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.assets.createFromFile(a)),
  );
}
