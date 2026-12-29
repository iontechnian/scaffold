import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";

/** A reference label as markdown matches it: case and runs of whitespace don't count. */
const normalize = (label: string) => label.replace(/^\[|\]$/g, "").trim().replace(/\s+/g, " ").toLowerCase();

const definitionsByTree = new WeakMap<Tree, Map<string, string>>();

/** The page's reference definitions (`[label]: url`), label to URL, the first one winning as in markdown. */
function definitions(state: EditorState): Map<string, string> {
  const tree = syntaxTree(state);
  let defs = definitionsByTree.get(tree);
  if (!defs) {
    const found = new Map<string, string>();
    tree.iterate({
      enter: (n) => {
        if (n.name !== "LinkReference") return;
        const label = n.node.getChild("LinkLabel");
        const url = n.node.getChild("URL");
        const key = label && normalize(state.sliceDoc(label.from, label.to));
        if (key && url && !found.has(key)) found.set(key, state.sliceDoc(url.from, url.to));
        return false;
      },
    });
    definitionsByTree.set(tree, (defs = found));
  }
  return defs;
}

/**
 * Where a `Link` node goes: its `(url)`, or the URL of the reference it names (`[text][ref]`,
 * `[text][]`, `[text]`). Null when it names no definition: the parser calls any `[text]` a link,
 * but markdown (and the reading view) shows `[WIP]` or `[1]` as the plain text it is.
 */
export function linkTarget(state: EditorState, link: SyntaxNode): string | null {
  const url = link.getChild("URL");
  if (url) return state.sliceDoc(url.from, url.to);
  const marks = link.getChildren("LinkMark");
  const label = link.getChild("LinkLabel");
  const named = label && label.to - label.from > 2 ? state.sliceDoc(label.from, label.to) : marks[1] ? state.sliceDoc(link.from + 1, marks[1].from) : "";
  const key = normalize(named);
  return key ? (definitions(state).get(key) ?? null) : null;
}
