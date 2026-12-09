import type { Db } from "../shared/db.js";
import type { LinkTarget } from "./link-target.js";
import type { ParsedLink } from "./parsed-link.js";

/**
 * How a module makes the URI schemes it owns (`task://`, `doc://`, ...) resolvable by every other
 * module (docs/suite/platform.md §5, decisions.md D6). Declared on its `ScaffoldModule` as `links`;
 * `Scaffold.open` builds one `LinkRegistry` from all of them. A resolver is stateless: it is built
 * once with the module object and gets the executor on every call.
 */
export interface LinkResolver {
  /** Scheme names without "://", lowercase, e.g. ["task"]. A scheme may be owned by one resolver only. */
  schemes: readonly string[];
  /**
   * Checks that a URI of one of its schemes is well formed and returns its parts (`splitLink` does
   * the splitting). Throws a VALIDATION `ScaffoldError` whose hint shows the expected form.
   */
  parse(uri: string): ParsedLink;
  /**
   * Looks up a batch of links of one scheme, already parsed by `parse`, with as few queries as it
   * can (one, for Tasker's). Returns an entry keyed by `uri` for every link whose object exists;
   * missing objects are simply absent. `db` holds the module's tables (bind it to your own `DB`), and
   * may be a transaction.
   */
  describe(db: Db<any>, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>>;
  /**
   * How to recover when a link of these schemes names nothing, used by `LinkRegistry.normalize`'s
   * NOT_FOUND (e.g. GitHub's: link the pull request first, or use its https:// URL). Omitted, the
   * registry's general hint is used.
   */
  readonly missingHint?: string;
}
