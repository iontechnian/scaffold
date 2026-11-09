import { useState } from "react";
import { Icon } from "../util";

interface Field {
  name: string;
  label: string;
  placeholder?: string;
  multiline?: boolean;
}

export function Modal({
  title,
  fields,
  onClose,
  onSubmit,
}: {
  title: string;
  fields: Field[];
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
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
            setError(err.hint ? `${err.message} ${err.hint}` : err.message);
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
          </label>
        ))}
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !values[fields[0]!.name]?.trim()}>
            Create
          </button>
        </footer>
      </form>
    </div>
  );
}
