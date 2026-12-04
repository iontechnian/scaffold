import { useEffect, useState } from "react";
import type { DiagramEnv, LinkOption } from "../../env.js";

/**
 * Adds a link (diagram.md §6): type to search tasks and docs (when the app offers a search), pick
 * one, or press Enter to add what was typed: a link as it is (`task://WEB-12`, `https://...`), or a
 * path in the repository as `file://`.
 */
export function LinkPicker({ env, onAdd }: { env: DiagramEnv; onAdd: (uri: string) => void }) {
  const [text, setText] = useState("");
  const [options, setOptions] = useState<LinkOption[]>([]);
  const query = text.trim();
  useEffect(() => {
    const search = env.links.search;
    if (!search || query.length < 2 || query.includes("://")) return setOptions([]);
    let live = true;
    const t = setTimeout(() => search(query).then((o) => live && setOptions(o), () => live && setOptions([])), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);
  const add = (uri: string) => {
    onAdd(uri);
    setText("");
    setOptions([]);
  };
  const typed = query.includes("://") ? query : `file://${query.replace(/^\.?\/+/, "")}`;
  return (
    <div className="dg-link-picker">
      <input
        value={text}
        placeholder={env.links.search ? "Search tasks and docs, or a file path" : "A link or a file path"}
        aria-label="Add a link"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && query) add(options[0] && !query.includes("://") && !query.includes("/") ? options[0].uri : typed);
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
