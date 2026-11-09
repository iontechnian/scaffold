// Checklists (TASKER-13): the checklist section of the task drawer.
import { useEffect, useState } from "react";
import { api, type ChecklistItemDTO, type EditChecklistOps, type Overview } from "../api";
import { Icon, timeAgo } from "../util";

interface Props {
  taskRef: string;
  items: ChecklistItemDTO[];
  actors: Overview["actors"];
  /** Called after every successful edit, so the drawer reloads the task. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function Checklist({ taskRef, items: initial, actors, onChanged, onError }: Props) {
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState("");
  useEffect(() => setItems(initial), [initial]);

  const names = new Map(actors.map((a) => [a.id, a.display_name || a.id]));
  const done = items.filter((i) => i.checked).length;

  const edit = async (ops: EditChecklistOps) => {
    try {
      const res = await api.editChecklist(taskRef, ops);
      setItems(res.checklist);
      onChanged();
    } catch (e: any) {
      onError(e.hint ? `${e.message} ${e.hint}` : e.message);
    }
  };

  return (
    <section className="section checklist">
      <h3>
        Checklist{items.length > 0 && ` · ${done}/${items.length}`}
      </h3>
      {items.length > 0 && (
        <div className="checklist-progress" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
          <span style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}
      <ul className="checklist-items">
        {items.map((it) => (
          <ChecklistRow
            key={it.id}
            item={it}
            tickedBy={it.checked_by ? names.get(it.checked_by) ?? it.checked_by : null}
            onToggle={() => {
              setItems((cur) => cur.map((c) => (c.id === it.id ? { ...c, checked: !c.checked } : c)));
              edit(it.checked ? { uncheck: [it.id] } : { check: [it.id] });
            }}
            onRename={(text) => edit({ rename: [{ item: it.id, text }] })}
            onRemove={() => edit({ remove: [it.id] })}
          />
        ))}
      </ul>
      <form
        className="add-sub"
        onSubmit={async (e) => {
          e.preventDefault();
          const text = draft.trim();
          if (!text) return;
          setDraft("");
          await edit({ add: [text] });
        }}
      >
        <Icon name="plus" size={13} />
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add checklist item" />
      </form>
    </section>
  );
}

function ChecklistRow({
  item,
  tickedBy,
  onToggle,
  onRename,
  onRemove,
}: {
  item: ChecklistItemDTO;
  tickedBy: string | null;
  onToggle: () => void;
  onRename: (text: string) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  useEffect(() => setDraft(item.text), [item.text]);

  const save = () => {
    setEditing(false);
    const text = draft.trim();
    if (text && text !== item.text) onRename(text);
    else setDraft(item.text);
  };
  const title = item.checked && tickedBy ? `Ticked by ${tickedBy}${item.checked_at ? ` · ${timeAgo(item.checked_at)}` : ""}` : undefined;

  return (
    <li className={item.checked ? "done" : ""} title={title}>
      <input type="checkbox" checked={item.checked} onChange={onToggle} aria-label={`Tick "${item.text}"`} />
      {editing ? (
        <input
          className="checklist-edit"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(item.text);
              setEditing(false);
            }
          }}
        />
      ) : (
        <span className="checklist-text" onDoubleClick={() => setEditing(true)}>
          {item.text}
        </span>
      )}
      {item.checked && tickedBy && <span className="checklist-by">{tickedBy}</span>}
      <span className="checklist-actions">
        <button className="icon-btn" title="Edit text" onClick={() => setEditing(true)}>
          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
          </svg>
        </button>
        <button className="icon-btn" title="Delete item" onClick={onRemove}>
          <Icon name="x" size={13} />
        </button>
      </span>
    </li>
  );
}
