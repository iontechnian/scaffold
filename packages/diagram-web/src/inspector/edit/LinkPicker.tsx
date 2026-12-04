import { useEffect, useState } from "react";
import type { DiagramEnv, LinkOption } from "../../env.js";

/**
 * Adds a link (diagram.md §6): type to search tasks and docs (when the app offers a search), pick
 * one, or press Enter to add what was typed: a link as it is (`task://WEB-12`, `https://...`), or a
 * path in the repository as `file://`.
 */
export function LinkPicker({ env, onAdd }: { env: DiagramEnv; onAdd: (uri: string) => void }) {
  const [text, setText] = useState("");
  // The options and the query they were found for: Enter picks the first only when it answers what is typed now.
  const [found, setFound] = useState<{ query: string; options: LinkOption[] }>({ query: "", options: [] });
  const [enterPending, setEnterPending] = useState(false);
  const query = text.trim();
  const searchable = Boolean(env.links.search) && query.length >= 2 && !query.includes("://") && !query.includes("/");
  const options = found.query === query ? found.options : [];
  useEffect(() => {
    const search = env.links.search;
    if (!search || query.length < 2 || query.includes("://")) return setFound({ query, options: [] });
    let live = true;
    const done = (o: LinkOption[]) => live && setFound({ query, options: o });
    const t = setTimeout(() => search(query).then(done, () => done([])), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);
  const add = (uri: string) => {
    onAdd(uri);
    setText("");
    setFound({ query: "", options: [] });
    setEnterPending(false);
  };
  const typed = query.includes("://") ? query : `file://${query.replace(/^\.?\/+/, "")}`;
  // Enter pressed before the search for this text came back: decide once it has.
  useEffect(() => {
    if (enterPending && found.query === query) add(options[0]?.uri ?? typed);
  }, [enterPending, found]);
  return (
    <div className="dg-link-picker">
      <input
        value={text}
        placeholder={env.links.search ? "Search tasks and docs, or a file path" : "A link or a file path"}
        aria-label="Add a link"
        onChange={(e) => {
          setText(e.target.value);
          setEnterPending(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && query) {
            if (!searchable) add(typed);
            else if (found.query === query) add(options[0]?.uri ?? typed);
            else setEnterPending(true);
          }
          if (e.key === "Escape") setText("");
        }}
      />
      {query && (
        <ul className="dg-link-options" role="listbox">
          {options.map((o) => (
            <li key={o.uri}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(o.uri)}>
                <span className="dg-link-title">{o.title}</span> <span className="dg-kind">{o.kind}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="dg-link-typed" onMouseDown={(e) => e.preventDefault()} onClick={() => add(typed)}>
              Add <code>{typed}</code>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
