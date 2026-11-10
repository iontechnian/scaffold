import { useState } from "react";
import type { StatusCategory } from "../../api";
import { CATEGORY_LABEL, Icon } from "../../util";
import { CATEGORIES } from "./categories";

/** The "add status" form at the end of the status list. */
export function NewStatus({ busy, onAdd }: { busy: boolean; onAdd: (input: { name: string; category: StatusCategory; description?: string }) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<StatusCategory>("in_progress");
  return (
    <form
      className="status-new"
      onSubmit={async (e) => {
        e.preventDefault();
        if (name.trim() && (await onAdd({ name: name.trim(), category }))) setName("");
      }}
    >
      <Icon name="plus" size={14} />
      <input placeholder="New status name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <select aria-label="Category for new status" value={category} onChange={(e) => setCategory(e.target.value as StatusCategory)}>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </select>
      <button className="btn" disabled={busy || !name.trim()}>
        Add status
      </button>
    </form>
  );
}
