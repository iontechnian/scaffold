import { type Db, invalid, type LinkRegistry, ScaffoldError } from "@scaffold/platform-core";
import type { TaskListAccess } from "./task-list.port.js";

/**
 * A kind of block in a markdown page (docs/suite/docs.md §10.2, decisions.md D100): a section of a
 * page that is more than prose, written in the markdown text. Docs owns the registry; other modules
 * add kinds through Docs' needs (`DocsNeeds.blocks`), as they add doc kinds, so docs-core never
 * imports them.
 */
export interface BlockKind {
  /** Lowercase name shown on the block, e.g. "tasks". */
  readonly name: string;
  /**
   * What makes a block of this kind: a fenced code block whose info string's first word is `fence`
   * (```` ```tasks ````), or an embed of a doc of kind `embedOf` (`![...](doc://...)`, the diagram
   * kind; the target's kind is looked up when the page is read or saved, `embedTargets`).
   */
  readonly match: { fence: string } | { embedOf: string };
  /** One line for agents and the server instructions: what the block shows and how to write one. */
  readonly description: string;
  /** Reads a block's text. Pure: a parse error is kept on the block (`error`), never thrown. */
  parse(source: BlockSource): ParsedBlock;
  /**
   * Checks a block a write adds or changes, on `create_doc` and `update_doc` (after `parse`, when it
   * found no error). Throws VALIDATION with a hint naming the bad key and the valid ones; the
   * registry adds which block it is (its line and section) to the message.
   */
  validate?(block: ParsedBlock, context: BlockWriteContext): Promise<void> | void;
  /**
   * What the blocks of this kind in one read contain, all at once (one query, not one per block),
   * in the same order. A block that can't be resolved gets an `error`; a throw marks every block of
   * the batch with it. Must not write.
   */
  resolve(blocks: ParsedBlock[], context: BlockReadContext): Promise<ResolvedBlock[]>;
  /**
   * The one-line form in `get_doc`'s outline, e.g. "tasks: space DOCS, status todo: 7 tasks". Also
   * given unresolved blocks (`get_doc` with `blocks: false`), which carry only what `parse` found.
   */
  describe(block: ResolvedBlock): string;
  /**
   * The text `search_docs` matches as part of the page, for a block whose content is its own doc
   * (a page's owned diagram: its labels and descriptions, docs.md §10.3). Given the doc's stored
   * content; null when it has none to search.
   */
  searchText?(content: string | null): string | null;
}

/** A block as found in the page's text, before its kind reads it. */
export interface BlockSource {
  /** The kind's name. */
  kind: string;
  /** The block's markdown as written (the whole fence, its lines' container markers removed). */
  raw: string;
  /** A fenced block's body: the text between its fences. */
  body: string;
  /** A fenced block's info string after the kind's word (```` ```tasks extra ```` gives "extra"). */
  info: string;
  /** An embed's link as written (`doc://arch/doc_...#node=api`); absent on a fenced block. */
  target?: string;
  /** Where it starts in the page's content (a string index). */
  offset: number;
  /** Its first line, from 1. */
  line: number;
}

/** A block's error, read in place of its content: `get_doc` never fails for a block. */
export interface BlockError {
  code: string;
  message: string;
  hint?: string;
}

/** A block as its kind parsed it. */
export interface ParsedBlock extends BlockSource {
  /** The id `#block=<id>` links name, read from the text alone; null when it has none. */
  id: string | null;
  /** What parsing knows, as `get_doc` shows it with `blocks: false` (a filter, a link). */
  fields?: Record<string, unknown>;
  /** The kind's own parse result, for `validate` and `resolve`. */
  data?: unknown;
  /** Why the text doesn't read as a block of its kind. */
  error?: BlockError;
}

/** A block with its content, as `get_doc` shows it. */
export interface ResolvedBlock extends ParsedBlock {
  /** What it contains (a list's tasks and total, a diagram's outline). Absent when unresolved. */
  content?: Record<string, unknown>;
}

/** What `BlockKind.validate` is given: the scope's link registry and the write's transaction. */
export interface BlockWriteContext {
  links: LinkRegistry;
  db: Db<any>;
  /** Tasker's task lists, bound to the caller (`DocsNeeds.taskList`); absent when Tasker isn't loaded. */
  taskList?: TaskListAccess;
}

/** What `BlockKind.resolve` is given: the page read, the scope's link registry and the read's executor. */
export interface BlockReadContext {
  /** The page's id and readable link; null for block text resolved without a page (the web's resolve of a draft). */
  page: { id: string; uri: string } | null;
  links: LinkRegistry;
  db: Db<any>;
  /** Tasker's task lists, bound to the caller (`DocsNeeds.taskList`); absent when Tasker isn't loaded. */
  taskList?: TaskListAccess;
  /** The most tasks one tasks block lists here, whatever its `limit` (get_doc: 20); its own `limit` when absent. */
  maxTasks?: number;
}

/** A block kind's name or fence word: lowercase, so matching doesn't depend on case. */
const BLOCK_NAME = /^[a-z][a-z0-9-]*$/;

/** A block's error from whatever was thrown: a ScaffoldError keeps its code and hint. */
export function blockError(error: unknown): BlockError {
  if (error instanceof ScaffoldError) return { code: error.code, message: error.message, ...(error.hint ? { hint: error.hint } : {}) };
  return { code: "INTERNAL", message: error instanceof Error ? error.message : String(error) };
}

/**
 * Every block kind loaded. Checked (names, duplicate names and fence words) when it is built, which
 * `blockKinds` does once per list of contributed kinds.
 */
export class BlockKindRegistry {
  private readonly kinds = new Map<string, BlockKind>();
  private readonly fences = new Map<string, BlockKind>();
  private readonly embeds = new Map<string, BlockKind>();

  constructor(kinds: readonly BlockKind[]) {
    for (const kind of kinds) {
      if (!BLOCK_NAME.test(kind.name)) {
        throw invalid(`Block kind name "${kind.name}" isn't lowercase letters, digits and hyphens.`, 'Name the block kind in lowercase, e.g. "tasks".');
      }
      if (this.kinds.has(kind.name)) {
        throw new ScaffoldError("CONFLICT", `Block kind "${kind.name}" is registered twice.`, "Give each module's block kind its own name, and pass each kind to docsModule once.");
      }
      if ("fence" in kind.match) {
        const fence = kind.match.fence;
        if (!BLOCK_NAME.test(fence)) throw invalid(`Block kind "${kind.name}" matches fence "${fence}", which isn't one lowercase word.`, 'Match a lowercase info string, e.g. { fence: "tasks" }.');
        const taken = this.fences.get(fence);
        if (taken) throw new ScaffoldError("CONFLICT", `Block kinds "${taken.name}" and "${kind.name}" both match \`\`\`${fence} fences.`, "Give each block kind its own fence word.");
        this.fences.set(fence, kind);
      } else {
        const docKind = kind.match.embedOf;
        const taken = this.embeds.get(docKind);
        if (taken) throw new ScaffoldError("CONFLICT", `Block kinds "${taken.name}" and "${kind.name}" both match embeds of ${docKind} docs.`, "Give each doc kind one block kind.");
        this.embeds.set(docKind, kind);
      }
      this.kinds.set(kind.name, kind);
    }
  }

  /** Whether any kind is loaded: without one, pages are read without looking for blocks. */
  get empty(): boolean {
    return this.kinds.size === 0;
  }

  all(): BlockKind[] {
    return [...this.kinds.values()];
  }

  /** The kind whose fence word is this info string's first word (lowercase), if any. */
  byFence(word: string): BlockKind | undefined {
    return this.fences.get(word);
  }

  /** Whether any kind matches embeds: only then are a page's `doc://` embeds looked at. */
  get matchesEmbeds(): boolean {
    return this.embeds.size > 0;
  }

  /** The kind matching embeds of docs of this doc kind, if any. */
  byEmbedOf(docKind: string): BlockKind | undefined {
    return this.embeds.get(docKind);
  }

  /** The kind that answers for an embed whose target's kind isn't known (a synchronous read of the text alone, `fragments`): the first embed kind. */
  anyEmbedKind(): BlockKind | undefined {
    return this.embeds.values().next().value;
  }

  /** A kind by name; blocks are only ever made by registered kinds. */
  get(name: string): BlockKind {
    const kind = this.kinds.get(name);
    if (!kind) throw new ScaffoldError("NOT_FOUND", `Block kind "${name}" not found.`, `Loaded block kinds: ${[...this.kinds.keys()].join(", ") || "none"}.`);
    return kind;
  }
}
