import { useState } from "react";
import { Icon } from "../util";

export function QuickAdd({ onAdd, placeholder }: { onAdd: (title: string) => Promise<void>; placeholder: string }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="quickadd"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim()) return;
        setBusy(true);
        try {
          await onAdd(value.trim());
          setValue("");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="plus" size={14} />
      <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} disabled={busy} />
    </form>
  );
}
