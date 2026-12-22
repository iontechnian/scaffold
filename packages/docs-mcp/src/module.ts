import type { Services } from "@scaffold/docs-core";
import type { McpModule } from "@scaffold/platform-mcp";
import { DOCS_INSTRUCTIONS } from "./instructions.js";
import { registerDocResource } from "./resources/doc.js";
import { registerAssetTools } from "./tools/assets.js";
import { registerAttachmentTools } from "./tools/attachments.js";
import { registerCollectionTools } from "./tools/collections.js";
import { registerDocSearchTools } from "./tools/doc-search.js";
import { registerDocTools } from "./tools/docs.js";
import { registerUploadTools } from "./tools/uploads.js";

/**
 * Docs as an MCP module (docs/suite/platform.md §7), composed by platform-mcp's
 * `createMcpServer(scaffold, modules)` after Tasker's. One file per entity; register each with one
 * line here, in the order clients list them.
 */
export const docsMcp: McpModule<Services> = {
  name: "docs",
  instructions: DOCS_INSTRUCTIONS,
  tools: [registerDocTools, registerDocSearchTools, registerCollectionTools, registerAssetTools, registerUploadTools, registerAttachmentTools],
  resources: [registerDocResource],
};
