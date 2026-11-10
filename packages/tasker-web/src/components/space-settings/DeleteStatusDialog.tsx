import { useState } from "react";
import type { StatusDTO } from "../../api";
import { CATEGORY_LABEL, Icon } from "../../util";

/** Asked when a status still has tasks: where to move them before the status is deleted. */
export function DeleteStatusDialog({
  status,
  count,
  others,
  onClose,
  onConfirm,
}: {
  status: StatusDTO;
  count: number;
  others: StatusDTO[];
  onClose: () => void;
  onConfirm: (moveTo: string) => Promise<void>;
}) {
  const [moveTo, setMoveTo] = useState((others.find((s) => s.category === status.category) ?? others[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onConfirm(moveTo);
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>Delete "{status.name}"?</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <p className="settings-help">
          {count} task{count === 1 ? " is" : "s are"} in this status (archived ones included). Choose where to move {count === 1 ? "it" : "them"}.
        </p>
        <label className="field">
          <span>Move tasks to</span>
          <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({CATEGORY_LABEL[s.category]})
              </option>
            ))}
          </select>
        </label>
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary danger" disabled={busy || !moveTo}>
            Move tasks and delete
          </button>
        </footer>
      </form>
    </div>
  );
}
