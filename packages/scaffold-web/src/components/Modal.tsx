import { useState } from "react";
import { failureMessage } from "../api-failure";
import { Icon } from "../util";

interface Field {
  name: string;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  /** A line under the field, worked out from what's typed so far (e.g. the key a name gives). */
  note?: (values: Record<string, string>) => string | null;
}

export function Modal({
  title,
  fields,
  onClose,
  onSubmit,
  initial = {},
  submitLabel = "Create",
  onAuthRequired,
}: {
  title: string;
  fields: Field[];
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  /** Starting values, for a modal that edits something (e.g. renaming a folder). */
  initial?: Record<string, string>;
  submitLabel?: string;
  /** Called instead of showing the error when the session has expired, so the app asks for sign-in. */
  onAuthRequired?: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(initial);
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
            await onSubmit(values);
            onClose();
          } catch (err: any) {
            setError(onAuthRequired ? failureMessage(err, onAuthRequired) : err.hint ? `${err.message} ${err.hint}` : err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        {fields.map((f, i) => (
          <label key={f.name} className="field">
            <span>{f.label}</span>
            {f.multiline ? (
              <textarea rows={3} placeholder={f.placeholder} value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            ) : (
              <input autoFocus={i === 0} placeholder={f.placeholder} value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            )}
            {f.note?.(values) && <small className="muted small">{f.note(values)}</small>}
          </label>
        ))}
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !values[fields[0]!.name]?.trim()}>
            {submitLabel}
          </button>
        </footer>
      </form>
    </div>
  );
}
