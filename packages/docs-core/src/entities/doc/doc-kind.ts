import { type Db, invalid, type LinkRegistry, ScaffoldError } from "@scaffold/platform-core";
import type { DocsTable } from "./doc.table.js";
import type { TaskListAccess } from "../block/task-list.port.js";

/**
 * A kind of doc (docs/suite/docs.md §2): how its content is checked, what `get_doc` returns for it
 * and which viewer the web app opens. Docs registers `markdown` and `file`; another module adds its
 * own through Docs' needs (`withNeeds(docsModule, { kinds: diagramDocKinds })`), so docs-core never
 * imports it.
 */
export interface DocKind {
  /** Lowercase name stored in `docs.kind`, e.g. "markdown". */
  readonly name: string;
  /** The web app's viewer for it, e.g. "markdown". */
  readonly viewer: string;
  /** One line for agents: what this kind is and what its content holds. */
  readonly description: string;
  /** true when content can be appended to (`update_doc` `append`); text formats only. */
  readonly appendable: boolean;
  /** true, or why `create_doc` can't create this kind. The hint says what to do instead. */
  readonly creatable: true | { hint: string };
  /**
   * true when a doc of this kind wraps an asset (`file`): `create_doc` then requires `asset`, and
   * `get_doc` returns the asset's metadata and content URL as `asset`. Other kinds refuse `asset`.
   */
  readonly wrapsAsset?: boolean;
  /**
   * Checks content given on create (`undefined` when none was given) or a replacement, and returns
   * what is stored. Throws VALIDATION with a hint saying what the kind accepts.
   */
  content(content: string | undefined): string | null;
  /**
   * For kinds whose content holds links (a diagram's nodes and edges): checks them through the link
   * registry and returns the content with each in the form to store (platform.md §5), after `content`
   * and inside the write's transaction, on `create_doc` and on every `update_doc` that changes the
   * content. Throws VALIDATION for a link that can't be stored (an unknown scheme). Without it,
   * content is stored as `content` returns it.
   */
  storeLinks?(content: string, context: DocWriteContext): Promise<string>;
  /**
   * Further checks of content, after `content` and `storeLinks`, inside the write's transaction, on
   * `create_doc` and on every `update_doc` that changes the content (markdown: the blocks it adds or
   * changes, docs.md §10.1). `previous` is the stored content (null on create). Throws VALIDATION.
   */
  validateContent?(content: string, previous: string | null, context: DocWriteContext): Promise<void>;
  /**
   * The kind's own fields on `get_doc` (markdown: its outline and content); a wrapped asset is
   * added by the service. `view` asks for part of the content (`section`) or all of it (`full`); a
   * kind without sections ignores it. `context` gives what a kind needs to describe its content
   * further, such as the link registry (a diagram's outline shows its links' readable form and flags
   * missing targets); a kind may then answer asynchronously. Must not write.
   */
  read(row: DocsTable, view: DocView | undefined, context: DocReadContext): Record<string, unknown> | Promise<Record<string, unknown>>;
  /**
   * For kinds whose content has sections (markdown): the content with one section replaced
   * (`update_doc` `section` + `section_content`). Kinds without it refuse `section`.
   */
  replaceSection?(content: string, section: string, replacement: string): string;
  /**
   * Checks the `#fragment`s of `doc://` links to a doc of this kind (markdown: a heading slug; a
   * diagram: `node=id`). Given the doc's stored content once, it returns a function that resolves
   * each fragment linked: what the link points at, or null when it names nothing in the doc (the
   * link is then a missing object). Without it, fragments are kept unchecked. Must not throw.
   */
  fragments?(content: string | null): (fragment: string) => DocFragment | null;
}

/** What a `doc://...#fragment` link points at inside a doc. */
export interface DocFragment {
  /** The fragment as links show and store it (markdown lowercases a heading slug). */
  fragment: string;
  /** What it is, when not the doc itself (e.g. "diagram-node"); the link's kind is "doc" otherwise. */
  kind?: string;
  /** Its title (a node's label); the doc's title otherwise. */
  title?: string;
}

/** What `DocKind.read` is given besides the row: where the doc is and how to describe its links. */
export interface DocReadContext {
  /** The doc's id. */
  id: string;
  /** The doc's readable link, `doc://arch/system-overview`. */
  uri: string;
  /** The scope's link registry (platform.md §5), for describing links the content holds. */
  links: LinkRegistry;
  /** The executor the doc was read on (`trx` inside a transaction). */
  db: Db<any>;
  /** Tasker's task lists bound to the caller, for tasks blocks (docs.md §10.2); absent when Tasker isn't loaded. */
  taskList?: TaskListAccess;
}

/** What `DocKind.storeLinks` is given: the scope's link registry and the write's executor. */
export interface DocWriteContext {
  links: LinkRegistry;
  /** The write's transaction. */
  db: Db<any>;
  /** Tasker's task lists bound to the caller, which checks tasks blocks' filters; absent when Tasker isn't loaded. */
  taskList?: TaskListAccess;
}

/** What part of a doc `get_doc` returns: by default an outline, plus the content when it is short. */
export interface DocView {
  /** One section, by its heading slug. */
  section?: string;
  /** The whole content, however long. */
  full?: boolean;
  /** The section holding this block, by its id (a `#block=<id>` link; markdown, docs.md §10.3). */
  block?: string;
  /** false: list blocks with only what parsing knows, without resolving their content (a cheap read). */
  blocks?: boolean;
}

/** A kind name: lowercase, as stored in `docs.kind` and matched by `get`. */
const KIND_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * Every doc kind loaded: Docs' own plus those other modules contribute. Checked (names, duplicates)
 * when it is built, which the container does once per list of contributed kinds (`kindRegistry`).
 */
export class DocKindRegistry {
  private readonly kinds = new Map<string, DocKind>();

  constructor(kinds: readonly DocKind[]) {
    for (const kind of kinds) {
      if (!KIND_NAME.test(kind.name)) {
        throw invalid(`Doc kind name "${kind.name}" isn't lowercase letters, digits and hyphens.`, 'Name the kind in lowercase, e.g. "diagram"; kind names are stored and matched lowercase.');
      }
      if (this.kinds.has(kind.name)) {
        throw new ScaffoldError("CONFLICT", `Doc kind "${kind.name}" is registered twice.`, "Give each module's doc kind its own name, and pass each kind to docsModule once.");
      }
      this.kinds.set(kind.name, kind);
    }
  }

  names(): string[] {
    return [...this.kinds.keys()];
  }

  /** The kind by name (any case); VALIDATION naming the known kinds otherwise. */
  get(name: string): DocKind {
    const kind = this.kinds.get(name.trim().toLowerCase());
    if (kind) return kind;
    throw invalid(`Unknown doc kind "${name}".`, `Use one of: ${this.names().join(", ")}.`);
  }

  /** The kind of a stored doc. A kind whose module isn't loaded falls back to a read-only view of its content. */
  of(row: DocsTable): DocKind {
    return this.kinds.get(row.kind) ?? unloadedKind(row.kind);
  }
}

/** A stored doc whose kind no loaded module registers (its module isn't loaded in this process). */
function unloadedKind(name: string): DocKind {
  return {
    name,
    viewer: "unknown",
    description: `A ${name} doc; the module that owns this kind isn't loaded.`,
    appendable: false,
    creatable: { hint: `Load the module that registers the "${name}" kind, or create a markdown page.` },
    content() {
      throw invalid(`The "${name}" doc kind isn't loaded on this server, so its content can't be checked or changed.`, "Load the module that registers this kind, or change only the title, slug, parent, position or archive state.");
    },
    read: (row) => ({ content: row.content }),
  };
}
