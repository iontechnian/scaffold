import { requestUploadShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

/**
 * `request_upload`: one-time upload URLs for files the agent has on its own machine (docs.md §4,
 * D9). Over HTTP the URLs use the origin the agent reached /mcp at, unless SCAFFOLD_PUBLIC_URL is set.
 */
export function registerUploadTools({ server, run }: McpContext) {
  server.registerTool(
    "request_upload",
    {
      title: "Get upload URLs for files",
      description:
        "Upload files (screenshots, video, PDF, logs) without sending their bytes through this conversation: pass up to 20 files at once and get, for each, its asset link (asset://ast_..., usable in pages and evidence right away) and a ready-to-run curl command that PUTs the file to a one-time URL (no token needed; it expires in 15 minutes and works once). Run each command in a POSIX shell (bash, sh, zsh; on Windows, Git Bash or WSL, not cmd or PowerShell; or use upload_file when it is listed) in the directory that holds the file, or change the path after @. The server checks each file's type against its media_type; until its command has run, the asset is pending and shows as uploading. A failed PUT can be retried with the same command until it expires.",
      inputSchema: { ...requestUploadShape, ...actingAsShape },
      annotations: write,
    },
    // Wrapped to read the HTTP request's origin from the SDK's `extra` (absent over stdio).
    (args, extra) => run<typeof args>((s, a) => s.services.uploads.requestUploads(a, extra.requestInfo?.url?.origin ?? null))(args),
  );
}
