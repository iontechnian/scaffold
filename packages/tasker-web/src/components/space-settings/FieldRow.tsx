import { useState } from "react";
import type { FieldDTO } from "../../api";
import { Icon } from "../../util";
import { FIELD_TYPE_LABEL } from "./field-types";
import { OptionEditor } from "./OptionEditor";

export type FieldPatch = { name?: string; description?: string | null; options?: string[]; archived?: boolean };

/** One custom field definition: rename, describe, reorder, archive or restore, and for select fields edit the options. The type is fixed. */
export function FieldRow({
  field,
  busy,
  first,
  last,
  onUpdate,
  onMove,
}: {
  field: FieldDTO;
  busy: boolean;
  first: boolean;
  last: boolean;
  onUpdate: (patch: FieldPatch) => Promise<boolean>;
  onMove: (delta: number) => void;
}) {
  const [name, setName] = useState(field.name);
  const [description, setDescription] = useState(field.description ?? "");

  const saveName = () => {
    if (!name.trim()) setName(field.name);
    else if (name.trim() !== field.name) onUpdate({ name: name.trim() }).then((ok) => ok || setName(field.name));
  };
  const saveDescription = () => {
    if (description.trim() !== (field.description ?? "")) onUpdate({ description: description.trim() || null });
  };

  return (
    <div className={`status-row field-row${field.archived ? " archived" : ""}`}>
      <div className="status-order">
        <button className="icon-btn" title="Move up" disabled={busy || first} onClick={() => onMove(-1)}>
          <Icon name="up" size={14} />
        </button>
        <button className="icon-btn" title="Move down" disabled={busy || last} onClick={() => onMove(1)}>
          <Icon name="down" size={14} />
        </button>
      </div>
      <div className="status-fields">
        <div className="status-line">
          <input
            className="status-name"
            aria-label="Field name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <span className="field-type" title="The type is fixed. To change it, archive this field and create another.">
            {FIELD_TYPE_LABEL[field.type]}
          </span>
          {field.archived && <span className="field-type">Archived</span>}
        </div>
        <textarea
          className="status-desc"
          aria-label="Field description"
          rows={1}
          value={description}
          maxLength={500}
          placeholder="What the field means and how to fill it; agents read this"
          onChange={(e) => setDescription(e.target.value)}
          onBlur={saveDescription}
        />
        {field.type === "select" && !field.archived && (
          <OptionEditor key={(field.options ?? []).join("\n")} options={field.options ?? []} busy={busy} onSave={(options) => onUpdate({ options })} />
        )}
      </div>
      {field.archived ? (
        <button className="btn small" disabled={busy} onClick={() => onUpdate({ archived: false })}>
          Restore
        </button>
      ) : (
        <button className="icon-btn" title={`Archive "${field.name}" (values are kept)`} disabled={busy} onClick={() => onUpdate({ archived: true })}>
          <Icon name="archive" size={14} />
        </button>
      )}
    </div>
  );
}
