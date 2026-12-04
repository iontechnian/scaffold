import { useEffect, useId, useState, type ReactNode } from "react";

/** The kinds the pickers suggest (diagram.md §2); any other text is fine too. */
export const NODE_KINDS = ["service", "database", "queue", "ui", "external", "actor", "process", "storage", "note"];
export const EDGE_KINDS = ["calls", "reads", "writes", "publishes", "depends_on", "contains", "flows_to"];

/**
 * A text field that saves when the person is done with it (Enter, or leaving it), so a whole word
 * is one edit and one undo step. Escape puts the stored text back. It follows the stored value when
 * that changes underneath (an undo, an agent's edit).
 */
export function TextField({ label, value, onSave, placeholder, required, list }: { label: string; value: string; onSave: (v: string) => void; placeholder?: string; required?: boolean; list?: string }) {
  const [text, setText] = useState(value);
  const id = useId();
  useEffect(() => setText(value), [value]);
  const save = () => {
    const v = text.trim();
    if (v === value || (required && !v)) return setText(value);
    onSave(v);
  };
  return (
    <label className="dg-field" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        value={text}
        placeholder={placeholder}
        list={list}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
          if (e.key === "Escape") setText(value);
        }}
      />
    </label>
  );
}

/** A kind: free text, with the suggested kinds offered as the person types. */
export function KindField({ value, onSave, kinds }: { value: string; onSave: (v: string) => void; kinds: string[] }) {
  const list = useId();
  return (
    <>
      <TextField label="Kind" value={value} onSave={onSave} placeholder={kinds.slice(0, 3).join(", ") + ", ..."} list={list} />
      <datalist id={list}>
        {kinds.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
    </>
  );
}

/** A description: markdown written in a text area, saved on leaving it, with a preview the app renders. */
export function DescriptionField({ value, onSave, render }: { value: string; onSave: (v: string) => void; render: (text: string) => ReactNode }) {
  const [text, setText] = useState(value);
  const [preview, setPreview] = useState(false);
  const id = useId();
  useEffect(() => setText(value), [value]);
  return (
    <div className="dg-field">
      <div className="dg-field-head">
        <label htmlFor={id}>Description</label>
        <button type="button" className="dg-ref" onClick={() => setPreview((p) => !p)} disabled={!text.trim()}>
          {preview ? "Write" : "Preview"}
        </button>
      </div>
      {preview && text.trim() ? (
        <div className="dg-description dg-preview">{render(text)}</div>
      ) : (
        <textarea id={id} rows={5} value={text} placeholder="Markdown: what it is, what it owns, why it exists" onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onSave(text)} />
      )}
    </div>
  );
}

/** A yes/no field, saved at once. */
export function CheckField({ label, checked, onSave }: { label: string; checked: boolean; onSave: (v: boolean) => void }) {
  return (
    <label className="dg-check">
      <input type="checkbox" checked={checked} onChange={(e) => onSave(e.target.checked)} /> {label}
    </label>
  );
}

/** A choice from a list (a node's group, a group's parent), "None" for no choice. */
export function SelectField({ label, value, options, onSave }: { label: string; value: string; options: { value: string; label: string }[]; onSave: (v: string) => void }) {
  const id = useId();
  return (
    <label className="dg-field" htmlFor={id}>
      <span>{label}</span>
      <select id={id} value={value} onChange={(e) => onSave(e.target.value)}>
        <option value="">None</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
