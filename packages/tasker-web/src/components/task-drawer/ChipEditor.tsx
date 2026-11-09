import { useState, type ReactNode } from "react";
import { Icon } from "../../util";

export function ChipEditor({
  items,
  suggestions,
  render,
  onAdd,
  onRemove,
  placeholder,
}: {
  items: string[];
  suggestions?: string[];
  render?: (item: string) => ReactNode;
  onAdd: (v: string) => void;
  onRemove: (v: string) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  const listId = `dl-${placeholder.replace(/\s/g, "")}`;
  return (
    <div className="chip-editor">
      {items.map((i) => (
        <span key={i} className="chip removable">
          {render ? render(i) : i}
          <button title="Remove" onClick={() => onRemove(i)}>
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) onAdd(draft.trim());
          setDraft("");
        }}
      >
        <input className="chip-input" list={suggestions ? listId : undefined} value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} />
        {suggestions && (
          <datalist id={listId}>
            {suggestions.filter((s) => !items.includes(s)).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
      </form>
    </div>
  );
}
