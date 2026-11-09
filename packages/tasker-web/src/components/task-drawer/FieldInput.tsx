import { useEffect, useState } from "react";
import type { FieldDTO, FieldValue } from "../../api";

/** Editor for one custom field value (TASKER-14): the input matches the field type; empty clears it. */
export function FieldInput({ field, value, onSave }: { field: FieldDTO; value: FieldValue | undefined; onSave: (v: string | number | null) => void }) {
  const current = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const title = field.description ?? undefined;

  if (field.type === "select") {
    return (
      <select className="inline-input" title={title} value={current} onChange={(e) => onSave(e.target.value || null)}>
        <option value="">—</option>
        {(field.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === "date") {
    return <input type="date" className="inline-input" title={title} value={current.slice(0, 10)} onChange={(e) => onSave(e.target.value || null)} />;
  }
  const commit = () => {
    const v = draft.trim();
    if (v === current) return;
    onSave(v === "" ? null : field.type === "number" ? Number(v) : v);
  };
  return (
    <input
      type={field.type === "number" ? "number" : "text"}
      step="any"
      className="inline-input field-input"
      title={title}
      placeholder="Empty"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
