import { useState, type MouseEvent } from "react";
import { Markdown } from "../../util";

export function EditableMarkdown({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const startEditing = () => {
    setDraft(value);
    setEditing(true);
  };
  // A single click anywhere opens the editor, except one that follows a link or ends a text selection.
  const onViewClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("a")) return;
    if (window.getSelection()?.toString()) return;
    startEditing();
  };
  if (editing) {
    return (
      <div className="md-edit">
        <textarea
          autoFocus
          rows={10}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(false);
            }
          }}
        />
        <div className="row-end">
          <button className="btn" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              onSave(draft);
              setEditing(false);
            }}
          >
            Save
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="md-view" title="Click to edit" onClick={onViewClick} onDoubleClick={startEditing}>
      {value ? <Markdown text={value} /> : <span className="muted">No description.</span>}
      <button className="btn ghost small edit-btn" onClick={startEditing}>
        Edit
      </button>
    </div>
  );
}
