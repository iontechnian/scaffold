import { invalid, ScaffoldError } from "@scaffold/platform-core";
import { parseSections, sectionAt, type Section } from "../markdown/sections.js";
import type { BlockKindRegistry, BlockWriteContext, ParsedBlock } from "./block-kind.js";
import { findPageBlocks } from "./embed-targets.js";

/**
 * Checks the blocks a write adds or changes (docs/suite/docs.md §10.1), on `create_doc` and on
 * every `update_doc` that changes a markdown page's content: a block that doesn't parse, or that its
 * kind's `validate` refuses, is VALIDATION naming the block (its line and section). Blocks are
 * compared by text with the stored content's, so a page saved with a block that no longer validates
 * can still be edited elsewhere. Ids are unique per page; two blocks sharing one are refused when
 * either is new or changed.
 */
export async function validateBlocks(content: string, previous: string | null, registry: BlockKindRegistry, context: BlockWriteContext): Promise<void> {
  if (registry.empty) return;
  const blocks = await findPageBlocks(content, registry, context.db);
  if (!blocks.length) return;
  const sections = parseSections(content);
  const stored = new Map<string, number>();
  for (const b of await findPageBlocks(previous ?? "", registry, context.db)) stored.set(keyOf(b), (stored.get(keyOf(b)) ?? 0) + 1);
  const changed = new Set<ParsedBlock>();
  for (const b of blocks) {
    const left = stored.get(keyOf(b)) ?? 0;
    if (left > 0) stored.set(keyOf(b), left - 1);
    else changed.add(b);
  }
  if (!changed.size) return;

  const byId = new Map<string, ParsedBlock>();
  for (const b of blocks) {
    if (b.id === null) continue;
    const other = byId.get(b.id);
    if (other && (changed.has(b) || changed.has(other))) {
      throw invalid(
        `${where(other, sections)} and ${where(b, sections)} both have id "${b.id}".`,
        "Give each block on a page its own id (lowercase letters, digits and hyphens); #block=<id> links name one block.",
      );
    }
    if (!other) byId.set(b.id, b);
  }

  for (const b of changed) {
    if (b.error) throw invalid(`${where(b, sections)}: ${b.error.message}`, b.error.hint ?? describeHint(b, registry));
    const kind = registry.get(b.kind);
    if (!kind.validate) continue;
    try {
      await kind.validate(b, context);
    } catch (error) {
      if (!(error instanceof ScaffoldError)) throw error;
      throw new ScaffoldError(error.code, `${where(b, sections)}: ${error.message}`, error.hint ?? describeHint(b, registry), error.details);
    }
  }
}

/** Blocks are compared by kind and text. */
const keyOf = (b: ParsedBlock) => `${b.kind}\n${b.raw}`;

/** "The tasks block at line 12 (section #editor-work)": which block, for an error message. */
export function where(b: ParsedBlock, sections: readonly Section[]): string {
  const section = sectionAt(sections, b.offset);
  return `The ${b.kind} block at line ${b.line}${section ? ` (section #${section.slug})` : ""}`;
}

function describeHint(b: ParsedBlock, registry: BlockKindRegistry): string {
  return `A ${b.kind} block: ${registry.get(b.kind).description}`;
}
