import { invalid, notFound } from "@scaffold/platform-core";
import type { BlockKindRegistry, ParsedBlock } from "../block/block-kind.js";
import { blockKinds, NO_BLOCKS } from "../block/block-kinds.js";
import { blockDto, outlineBlock, resolveBlocks } from "../block/block-read.js";
import { validateBlocks } from "../block/block-validate.js";
import { findBlocks } from "../block/blocks.js";
import { GET_DOC_TASKS } from "../block/tasks.block.js";
import { findSection, outline, parseSections, replaceSection, type Section, sectionAt, sectionDto } from "../markdown/sections.js";
import { describeEmbeds } from "./doc-embeds.js";
import { embedNames, findPageBlocks } from "../block/embed-targets.js";
import { embeddedDocLinks } from "../markdown/embeds.js";
import type { DocKind, DocReadContext } from "./doc-kind.js";
import { docStableUri, docUri } from "./doc-uri.js";

/** The largest markdown page stored, in characters. Long pages are read by section, but there is still a ceiling. */
export const MAX_MARKDOWN = 1_000_000;
/** Pages up to this many characters come with their content by default; longer ones with their outline only (decisions.md D11). */
export const INLINE_CONTENT = 8_000;
/** The `#fragment` naming a block: `#block=<id>` (docs/suite/docs.md §10.1). */
const BLOCK_FRAGMENT = "block=";

/**
 * A markdown page: the default kind. Read by outline and section (docs/suite/docs.md §5), with the
 * blocks of the loaded block kinds (§10): listed in the outline under their sections and resolved
 * under `blocks`, checked on save, and linked as `#block=<id>`.
 */
export function createMarkdownKind(blocks: BlockKindRegistry): DocKind {
  return {
    name: "markdown",
    viewer: "markdown",
    description: "A markdown page.",
    appendable: true,
    creatable: true,
    content(content) {
      const text = content ?? "";
      if (text.length > MAX_MARKDOWN) {
        throw invalid(`The page is ${text.length} characters; the most a page holds is ${MAX_MARKDOWN}.`, "Split the content into several pages, nested under one parent.");
      }
      return text;
    },
    validateContent: (content, previous, context) => validateBlocks(content, previous, blocks, context),
    /** Plus `embeds`, when the page (or the section read) embeds docs, and `blocks`, when it holds blocks. */
    async read(row, view = {}, context) {
      const content = row.content ?? "";
      const sections = parseSections(content);
      const found = await findPageBlocks(content, blocks, context.db);
      let section = view.section !== undefined ? findSection(content, view.section, sections) : undefined;
      if (view.block !== undefined) section = blockSection(found, view.block, sections) ?? undefined;
      // The blocks in what is returned: those inside the section read, else all of them.
      const shown = section ? found.filter((b) => b.offset >= section!.start && b.offset < section!.end) : found;
      const resolved = view.blocks === false || !shown.length ? shown : await resolveBlocks(shown, blocks, { page: { id: row.id, uri: context.uri }, links: context.links, db: context.db, taskList: context.taskList, maxTasks: GET_DOC_TASKS });
      const diagrams = await ownedDocs(row.id, content, context);
      const extras = async (text: string) => {
        const embeds = await describeEmbeds(text, context);
        return {
          ...(embeds.length ? { embeds } : {}),
          ...(resolved.length ? { blocks: resolved.map((b) => blockDto(b, sections)) } : {}),
          ...(diagrams.length ? { diagrams } : {}),
        };
      };
      if (section) {
        const dto = sectionDto(content, section);
        return { size: content.length, section: dto, ...(await extras(dto.content)) };
      }
      const toc = outline(content, sections).map((entry, i) => {
        const under = resolved.filter((b) => sectionAt(sections, b.offset) === sections[i]);
        return under.length ? { ...entry, blocks: under.map((b) => outlineBlock(b, blocks)) } : entry;
      });
      if (view.full || content.length <= INLINE_CONTENT) return { size: content.length, outline: toc, content, ...(await extras(content)) };
      return {
        size: content.length,
        outline: toc,
        content_omitted: `The page is ${content.length} characters, over the ${INLINE_CONTENT} returned by default. Read one section with \`section\` (a slug from the outline), or all of it with full: true.`,
        ...(await extras(content)),
      };
    },
    replaceSection,
    /** A fragment is a heading slug from the page's outline, matched in any case and shown lowercase, or `block=<id>`, a block's id. */
    fragments(content) {
      const text = content ?? "";
      const slugs = new Set(parseSections(text).map((s) => s.slug));
      let ids: Map<string, ParsedBlock> | undefined;
      return (fragment) => {
        if (fragment.startsWith(BLOCK_FRAGMENT)) {
          ids ??= new Map(findBlocks(text, blocks).flatMap((b) => (b.id === null ? [] : [[b.id, b] as const])));
          const block = ids.get(fragment.slice(BLOCK_FRAGMENT.length));
          return block ? { fragment, kind: "doc-block", title: `${block.kind} block ${block.id}` } : null;
        }
        const slug = fragment.toLowerCase();
        return slugs.has(slug) ? { fragment: slug } : null;
      };
    },
  };
}

/** A diagram a page owns, as `get_doc` lists it under `diagrams` (docs.md §10.4). */
export interface OwnedDiagramDTO {
  /** Its readable link. */
  uri: string;
  /** Its stable link (`doc://arch/doc_...`), what an embed of it writes. */
  stable_uri: string;
  title: string;
  /** Whether the page's text still embeds it; an unused one stays owned until it or the page is deleted. */
  used: boolean;
}

/** The docs this page owns (its diagrams), in tree order, each with whether the text still embeds it. */
async function ownedDocs(pageId: string, content: string, context: DocReadContext): Promise<OwnedDiagramDTO[]> {
  const rows: { id: string; slug: string; title: string; key: string }[] = await context.db
    .selectFrom("docs")
    .innerJoin("collections", "collections.id", "docs.collection_id")
    .select(["docs.id", "docs.slug", "docs.title", "collections.key"])
    .where("docs.owner_id", "=", pageId)
    .orderBy("docs.position")
    .orderBy("docs.id")
    .execute();
  if (!rows.length) return [];
  const hrefs = embeddedDocLinks(content);
  return rows.map((r) => ({
    uri: docUri(r.key, r.slug),
    stable_uri: docStableUri(r.key, r.id),
    title: r.title,
    used: hrefs.some((href) => embedNames(href, r, r.key)),
  }));
}

/** The block id a `#block=<id>` fragment names, or null when the fragment names no block. */
export function blockFragment(fragment: string): string | null {
  return fragment.startsWith(BLOCK_FRAGMENT) ? fragment.slice(BLOCK_FRAGMENT.length) : null;
}

/** The section holding the block with this id (null before the first heading); NOT_FOUND listing the page's block ids otherwise. */
function blockSection(found: readonly ParsedBlock[], id: string, sections: readonly Section[]): Section | null {
  const block = found.find((b) => b.id === id);
  if (block) return sectionAt(sections, block.offset);
  const ids = found.flatMap((b) => (b.id === null ? [] : [`"${b.id}"`]));
  throw notFound(`Block "${id}"`, ids.length ? `This page's block ids are: ${ids.join(", ")}.` : "This page has no blocks with ids; read it with get_doc.");
}

/** The markdown kind without block kinds: what a bare `docsModule` loads. */
export const markdownKind: DocKind = createMarkdownKind(blockKinds(NO_BLOCKS));
