import { asPlatformDb, invalid, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { docUri } from "../doc/doc-uri.js";
import type { DocRepository } from "../doc/doc.repository.js";
import { parseSections } from "../markdown/sections.js";
import type { BlockKindRegistry, BlockReadContext, ParsedBlock } from "./block-kind.js";
import { blockDto, resolveBlocks } from "./block-read.js";
import type { BlockDTO } from "./block.dto.js";
import type { ResolveBlocksInput } from "./block.shapes.js";
import { findPageBlocks } from "./embed-targets.js";
import type { TaskListAccess } from "./task-list.port.js";

/** What `resolve` answers: one entry per block asked for (or per block on the page), in order. */
export interface ResolveBlocksResult {
  page?: string;
  blocks: BlockDTO[];
}

/**
 * Blocks resolved for the web (docs/suite/docs.md §10.5, `svc.services.blocks`): block text, or a
 * page's stored blocks, read as the caller with the same kinds and DTO as get_doc's `blocks`, but
 * with each tasks block's own `limit` rather than get_doc's 20. Reads only.
 */
export class BlockService {
  constructor(
    private readonly db: Db,
    private readonly docs: DocRepository,
    private readonly blocks: BlockKindRegistry,
    private readonly links: LinkRegistry,
    private readonly taskList?: TaskListAccess,
  ) {}

  async resolve(input: ResolveBlocksInput): Promise<ResolveBlocksResult> {
    const db = this.db;
    let page: { id: string; uri: string; content: string } | null = null;
    if (input.page !== undefined) {
      const { doc, collection } = await this.docs.resolve(db, input.page);
      if (doc.kind !== "markdown") throw invalid(`${docUri(collection.key, doc.slug)} is a ${doc.kind} doc; only markdown pages hold blocks.`, "Pass a markdown page as `page`, or leave it out.");
      page = { id: doc.id, uri: docUri(collection.key, doc.slug), content: doc.content ?? "" };
    }
    const context: BlockReadContext = { page: page && { id: page.id, uri: page.uri }, links: this.links, db: asPlatformDb(db), taskList: this.taskList };

    if (!input.blocks) {
      if (!page) throw invalid("Nothing to resolve.", "Pass `blocks` (block text), `page` (a page's link), or both.");
      const found = await findPageBlocks(page.content, this.blocks, context.db);
      const sections = parseSections(page.content);
      const resolved = await resolveBlocks(found, this.blocks, context);
      return { page: page.uri, blocks: resolved.map((b) => blockDto(b, sections)) };
    }

    // Each source is read as a page of its own; one that doesn't hold exactly one block of its kind answers with an error in place.
    const parsed: (ParsedBlock | BlockDTO)[] = await Promise.all(
      input.blocks.map(async ({ kind, source }): Promise<ParsedBlock | BlockDTO> => {
        const found = (await findPageBlocks(source, this.blocks, context.db)).filter((b) => b.kind === kind);
        if (found.length === 1) return found[0]!;
        const known = this.blocks.all().map((k) => k.name);
        const error = !known.includes(kind)
          ? { code: "VALIDATION", message: `Block kind "${kind}" isn't loaded.`, hint: `Loaded block kinds: ${known.join(", ")}.` }
          : { code: "VALIDATION", message: found.length ? `The source holds ${found.length} ${kind} blocks.` : `The source isn't a ${kind} block.`, hint: `Pass one block's markdown as written. A ${kind} block: ${this.blocks.get(kind).description}` };
        return { id: null, kind, section: null, line: 1, error };
      }),
    );
    const toResolve = parsed.filter((p): p is ParsedBlock => "raw" in p);
    const resolved = await resolveBlocks(toResolve, this.blocks, context);
    let next = 0;
    return {
      ...(page ? { page: page.uri } : {}),
      blocks: parsed.map((p) => ("raw" in p ? blockDto(resolved[next++]!, []) : p)),
    };
  }
}
