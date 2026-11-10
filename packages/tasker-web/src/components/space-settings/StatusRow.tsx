import { useEffect, useState } from "react";
import type { StatusCategory, StatusDTO } from "../../api";
import { CATEGORY_COLOR, CATEGORY_LABEL, Icon } from "../../util";
import { CATEGORIES } from "./categories";

type StatusPatch = { name?: string; category?: StatusCategory; color?: string | null; description?: string | null };

export function StatusRow({
  status,
  busy,
  first,
  last,
  onUpdate,
  onMove,
  onDelete,
}: {
  status: StatusDTO;
  busy: boolean;
  first: boolean;
  last: boolean;
  onUpdate: (patch: StatusPatch) => Promise<boolean>;
  onMove: (delta: number) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(status.name);
  const [description, setDescription] = useState(status.description ?? "");
  const [color, setColor] = useState(status.color ?? CATEGORY_COLOR[status.category]);

  // The native colour picker fires on every drag step; save once it settles.
  useEffect(() => {
    if (color === (status.color ?? CATEGORY_COLOR[status.category])) return;
    const t = setTimeout(() => onUpdate({ color }), 400);
    return () => clearTimeout(t);
  }, [color]);

  const saveName = () => {
    if (!name.trim()) setName(status.name);
    else if (name.trim() !== status.name) onUpdate({ name: name.trim() }).then((ok) => ok || setName(status.name));
  };
  const saveDescription = () => {
    if (description.trim() !== (status.description ?? "")) onUpdate({ description: description.trim() || null });
  };

  return (
    <div className="status-row">
      <div className="status-order">
        <button className="icon-btn" title="Move up" disabled={busy || first} onClick={() => onMove(-1)}>
          <Icon name="up" size={14} />
        </button>
        <button className="icon-btn" title="Move down" disabled={busy || last} onClick={() => onMove(1)}>
          <Icon name="down" size={14} />
        </button>
      </div>
      <input className="status-color" type="color" title="Colour" value={color} onChange={(e) => setColor(e.target.value)} />
      <div className="status-fields">
        <div className="status-line">
          <input
            className="status-name"
            aria-label="Status name"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <select aria-label="Category" value={status.category} disabled={busy} onChange={(e) => onUpdate({ category: e.target.value as StatusCategory })}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
        <textarea
          className="status-desc"
          aria-label="Status description"
          rows={1}
          value={description}
          placeholder="What this status means, e.g. who moves tasks in or out of it"
          onChange={(e) => setDescription(e.target.value)}
          onBlur={saveDescription}
        />
      </div>
      <button className="icon-btn danger" title={`Delete "${status.name}"`} disabled={busy} onClick={onDelete}>
        <Icon name="trash" size={14} />
      </button>
    </div>
  );
}
