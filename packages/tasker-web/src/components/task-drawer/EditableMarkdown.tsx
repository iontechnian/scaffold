import { useState } from "react";
import { Markdown } from "../../util";

export function EditableMarkdown({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <div className="md-edit">
        <textarea autoFocus rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />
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
    <div
      className="md-view"
      onDoubleClick={() => {
        setDraft(value);
        setEditing(true);
      }}
    >
      {value ? <Markdown text={value} /> : <span className="muted">No description.</span>}
      <button
        className="btn ghost small edit-btn"
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
      >
        Edit
      </button>
    </div>
  );
}
