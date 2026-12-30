import { sectionAt, type Section } from "../markdown/sections.js";
import { blockError, type BlockKindRegistry, type BlockReadContext, type ParsedBlock, type ResolvedBlock } from "./block-kind.js";
import type { BlockDTO, OutlineBlockDTO } from "./block.dto.js";

/**
 * The blocks' content, resolved by kind: each kind's blocks in one `resolve` call, the kinds
 * concurrently (docs/suite/docs.md §10.2). A block that fails keeps its error; a kind that throws
 * marks all its blocks with it, so a read never fails because of a block.
 */
export async function resolveBlocks(blocks: readonly ParsedBlock[], registry: BlockKindRegistry, context: BlockReadContext): Promise<ResolvedBlock[]> {
  const out: ResolvedBlock[] = [...blocks];
  const byKind = new Map<string, number[]>();
  blocks.forEach((b, i) => {
    if (b.error) return; // a block that didn't parse has nothing to resolve
    byKind.set(b.kind, [...(byKind.get(b.kind) ?? []), i]);
  });
  await Promise.all(
    [...byKind].map(async ([name, indexes]) => {
      const batch = indexes.map((i) => blocks[i]!);
      try {
        const resolved = await registry.get(name).resolve(batch, context);
        if (resolved.length !== batch.length) throw new Error(`Block kind "${name}" resolved ${resolved.length} blocks of ${batch.length}.`);
        indexes.forEach((i, n) => (out[i] = { ...resolved[n]!, ...sourceOf(batch[n]!) }));
      } catch (error) {
        const err = blockError(error);
        for (const i of indexes) out[i] = { ...blocks[i]!, error: err };
      }
    }),
  );
  return out;
}

/** The parts of a block its kind may not change: where and what it is. */
function sourceOf(b: ParsedBlock) {
  return { kind: b.kind, raw: b.raw, body: b.body, info: b.info, ...(b.target !== undefined ? { target: b.target } : {}), offset: b.offset, line: b.line, id: b.id };
}

/** A block as `get_doc` lists it: where it is, then its content, or what parsing knows when unresolved. */
export function blockDto(block: ResolvedBlock, sections: readonly Section[]): BlockDTO {
  return {
    id: block.id,
    kind: block.kind,
    section: sectionAt(sections, block.offset)?.slug ?? null,
    line: block.line,
    ...(block.content ?? block.fields ?? {}),
    ...(block.error ? { error: block.error } : {}),
  };
}

/** A block's outline line: its kind's `describe`, or its error. */
export function outlineBlock(block: ResolvedBlock, registry: BlockKindRegistry): OutlineBlockDTO {
  let summary: string;
  if (block.error) {
    summary = `${block.kind}: error: ${block.error.message}`;
  } else {
    try {
      summary = registry.get(block.kind).describe(block);
    } catch (error) {
      summary = `${block.kind}: error: ${blockError(error).message}`;
    }
  }
  return { id: block.id, kind: block.kind, summary };
}
