import type { BlockDTO } from "@scaffold/docs-core";
import { req } from "./client";

/** A block's text to resolve: its kind and its markdown as written (the whole ```tasks fence). */
export interface BlockSourceInput {
  kind: string;
  source: string;
}

export const blockApi = {
  /**
   * Block text resolved as the caller (`POST /api/docs/blocks/resolve`, docs.md §10.5), each answered
   * in order, as get_doc's `blocks` shows them; a tasks block lists up to its own `limit`. So an
   * unsaved draft renders like the saved page.
   */
  resolveBlocks: (blocks: BlockSourceInput[]) => req<{ blocks: BlockDTO[] }>("POST", "/api/docs/blocks/resolve", { blocks }),
};
