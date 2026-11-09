import { useState } from "react";
import { Icon } from "../../util";

export function AddSubtask({ onAdd }: { onAdd: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState("");
  return (
    <form
      className="add-sub"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft.trim()) return;
        await onAdd(draft.trim());
        setDraft("");
      }}
    >
      <Icon name="plus" size={13} />
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add subtask" />
    </form>
  );
}
