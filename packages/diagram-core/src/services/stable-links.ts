import { type Db, invalid, type LinkRegistry, ScaffoldError } from "@scaffold/platform-core";

/** One list of links to check, and how to name its owner in an error ("Op 2 (add_node \"y\")", "Node \"api\""). */
export interface LinkList {
  owner: string;
  links: readonly string[];
}

/**
 * The links of a diagram's nodes and edges in the form to store (platform.md §5; decisions.md D55),
 * shared by ops (`normalizeOpLinks`) and content written whole (`normalizeDiagramLinks`, the kind's
 * `storeLinks`): a link with a scheme no loaded module owns, or a malformed one, is refused
 * (VALIDATION naming its owner, with the registry's hint); a link to an existing object becomes its
 * stable form (`task://TASKER-12` becomes `task://tsk_...`), which survives a move or a slug change;
 * a link to an object that doesn't exist is kept as given (an agent may draw a task or doc before it
 * is made), and reads flag it as missing. `file://` and `https://` links are kept as they are. Each
 * list is then deduplicated, keeping the first, since two forms of one link store the same URI.
 * One registry read per scheme. Returns new lists, in the order given.
 */
export async function stableLinks(lists: readonly LinkList[], links: LinkRegistry, db: Db<any>): Promise<string[][]> {
  const uris = new Set<string>();
  for (const { owner, links: list } of lists) {
    for (const uri of list) {
      try {
        links.parse(uri);
      } catch (e) {
        if (!(e instanceof ScaffoldError)) throw e;
        throw invalid(`${owner}: ${e.message}`, e.hint ?? "Fix the link.");
      }
      uris.add(uri);
    }
  }
  if (!uris.size) return lists.map((l) => [...l.links]);
  const described = await links.describe([...uris], db);
  return lists.map((l) => [...new Set(l.links.map((uri) => described.get(uri)?.stable ?? uri))]);
}
