// Dialogs for saved views (TASKER-6): save as, rename, delete.
import { useState, type ReactNode } from "react";
import type { ViewDTO } from "../api";
import { failureMessage } from "../api-failure";
import { Icon } from "../util";

function Dialog({ title, submit, danger, disabled, onClose, onSubmit, onAuthRequired, children }: {
  title: string;
  submit: string;
  danger?: boolean;
  disabled?: boolean;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  /** Called instead of showing the error when the session has expired, so the app asks for sign-in. */
  onAuthRequired?: () => void;
  children: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await onSubmit();
            onClose();
          } catch (err) {
            setError(failureMessage(err, onAuthRequired));
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        {children}
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn ${danger ? "danger" : "primary"}`} disabled={busy || disabled}>
            {submit}
          </button>
        </footer>
      </form>
    </div>
  );
}

/** Save the current filters as a new view, in the current space or for everyone on the instance. */
export function SaveViewDialog({ spaceKey, summary, onClose, onAuthRequired, onSave }: {
  spaceKey?: string;
  summary: string;
  onClose: () => void;
  onAuthRequired?: () => void;
  onSave: (name: string, scope: string | undefined) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<string>(spaceKey ?? "");
  return (
    <Dialog title="Save view" submit="Save view" disabled={!name.trim()} onClose={onClose} onAuthRequired={onAuthRequired} onSubmit={() => onSave(name.trim(), scope || undefined)}>
      <label className="field">
        <span>Name</span>
        <input autoFocus placeholder="Needs review" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      {spaceKey && (
        <div className="field">
          <span>Show it under</span>
          <label className="radio">
            <input type="radio" name="scope" checked={scope === spaceKey} onChange={() => setScope(spaceKey)} />
            {spaceKey} only
          </label>
          <label className="radio">
            <input type="radio" name="scope" checked={scope === ""} onChange={() => setScope("")} />
            Views, for all spaces (keeps the {spaceKey} filter)
          </label>
        </div>
      )}
      <p className="dialog-note">
        Filters: {summary}. Everyone on this instance sees saved views, and agents can run them with <code>query_tasks</code>.
      </p>
    </Dialog>
  );
}

export function RenameViewDialog({ view, onClose, onAuthRequired, onRename }: { view: ViewDTO; onClose: () => void; onAuthRequired?: () => void; onRename: (name: string) => Promise<void> }) {
  const [name, setName] = useState(view.name);
  return (
    <Dialog title="Rename view" submit="Rename" disabled={!name.trim() || name.trim() === view.name} onClose={onClose} onAuthRequired={onAuthRequired} onSubmit={() => onRename(name.trim())}>
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
    </Dialog>
  );
}

export function DeleteViewDialog({ view, onClose, onAuthRequired, onDelete }: { view: ViewDTO; onClose: () => void; onAuthRequired?: () => void; onDelete: () => Promise<void> }) {
  return (
    <Dialog title="Delete view" submit="Delete" danger onClose={onClose} onAuthRequired={onAuthRequired} onSubmit={onDelete}>
      <p className="dialog-note">
        Delete “{view.name}”{view.space ? ` from ${view.space}` : ""} for everyone? Tasks aren't affected.
      </p>
    </Dialog>
  );
}
