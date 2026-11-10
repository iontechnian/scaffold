import { useState } from "react";
import { Icon } from "../../util";

/**
 * The options of a select field: add, remove, reorder and rename, each saving the whole list.
 * The server refuses to remove an option tasks still use (the page shows its message and hint), and
 * treats a case-only rename as renaming the stored values.
 */
export function OptionEditor({ options, busy, onSave }: { options: string[]; busy: boolean; onSave: (options: string[]) => Promise<boolean> }) {
  const [draft, setDraft] = useState(options);
  const [added, setAdded] = useState("");

  /** Saves a new list; on failure the editor goes back to what the server has. */
  const save = (next: string[]) => {
    setDraft(next);
    return onSave(next).then((ok) => ok || (setDraft(options), false));
  };
  const rename = (index: number) => {
    const value = draft[index]!.trim();
    if (!value) return setDraft(options);
    if (value !== options[index]) save(draft.map((o, i) => (i === index ? value : o)));
  };
  const move = (index: number, delta: number) => {
    const next = [...draft];
    const [o] = next.splice(index, 1);
    next.splice(index + delta, 0, o!);
    save(next);
  };
  const add = () => {
    const value = added.trim();
    if (!value) return;
    save([...draft, value]).then((ok) => ok && setAdded(""));
  };

  return (
    <div className="option-editor">
      <div className="option-rows">
        {draft.map((o, i) => (
          <div className="option-row" key={i}>
            <button className="icon-btn" title="Move up" disabled={busy || i === 0} onClick={() => move(i, -1)}>
              <Icon name="up" size={12} />
            </button>
            <button className="icon-btn" title="Move down" disabled={busy || i === draft.length - 1} onClick={() => move(i, 1)}>
              <Icon name="down" size={12} />
            </button>
            <input
              aria-label={`Option ${i + 1}`}
              value={o}
              maxLength={100}
              onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))}
              onBlur={() => rename(i)}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
            <button className="icon-btn danger" title={`Remove "${o}"`} disabled={busy || draft.length === 1} onClick={() => save(draft.filter((_, j) => j !== i))}>
              <Icon name="x" size={12} />
            </button>
          </div>
        ))}
      </div>
      <div className="option-add">
        <input
          aria-label="New option"
          placeholder="Add an option"
          value={added}
          maxLength={100}
          disabled={busy || draft.length >= 200}
          onChange={(e) => setAdded(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
        />
        <button type="button" className="btn small" disabled={busy || !added.trim() || draft.length >= 200} onClick={add}>
          Add
        </button>
      </div>
      <p className="settings-help small">
        Options in the order the drawer and agents list them. Removing one that tasks still use is refused. To rename an option in place, change only its
        case: tasks keep their value with the new spelling. Any other rename counts as removing it and adding a new one.
      </p>
    </div>
  );
}
