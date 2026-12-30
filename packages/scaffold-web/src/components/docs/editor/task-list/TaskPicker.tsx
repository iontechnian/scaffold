import { useEffect, useState } from "react";
import { api, type TaskSummary } from "../../../../api";
import { failureMessage } from "../../../../api-failure";
import { Icon } from "../../../../util";

interface Props {
  ids: string[];
  onChange: (ids: string[]) => void;
  onAuthRequired: () => void;
}

const REF = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
const SEARCH_DEBOUNCE_MS = 250;

/**
 * Insert > Task list's picked tasks (docs.md §10.5): search by ref or title (`api.queryTasks`, closed
 * tasks included), pick results in order, remove them again. A typed ref can be added as it is.
 */
export function TaskPicker({ ids, onChange, onAuthRequired }: Props) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<TaskSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = text.trim();
    if (!q) return setFound([]);
    let live = true;
    const timer = setTimeout(() => {
      api.queryTasks({ text: q, include_closed: true, limit: 8 }).then(
        (r) => live && (setFound(r.tasks), setError(null)),
        (e: unknown) => live && setError(failureMessage(e, onAuthRequired)),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text]);
  const add = (ref: string) => {
    const r = ref.toUpperCase();
    if (!ids.includes(r)) onChange([...ids, r]);
    setText("");
  };
  const typed = text.trim().toUpperCase();
  const typedRef = REF.test(typed) && !ids.includes(typed) && !found.some((t) => t.ref === typed) ? typed : null;

  return (
    <div className="task-picker">
      {!!ids.length && (
        <ul className="task-picker-picked" aria-label="Picked tasks">
          {ids.map((r) => (
            <li key={r} className="chip">
              {r}
              <button type="button" className="icon-btn" aria-label={`Remove ${r}`} onClick={() => onChange(ids.filter((x) => x !== r))}>
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="small">
        Find tasks
        <input value={text} placeholder="A ref or words of a title" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const first = typedRef ?? found.find((t) => !ids.includes(t.ref))?.ref;
              if (first) add(first);
            }
          }} />
      </label>
      {error && <div className="banner error small">{error}</div>}
      {(typedRef || found.length > 0) && (
        <ul className="task-picker-results" aria-label="Matching tasks">
          {typedRef && (
            <li>
              <button type="button" onClick={() => add(typedRef)}>
                <span className="ref">{typedRef}</span> <span className="muted">add this ref</span>
              </button>
            </li>
          )}
          {found.map((t) => (
            <li key={t.id}>
              <button type="button" disabled={ids.includes(t.ref)} onClick={() => add(t.ref)}>
                <span className="ref">{t.ref}</span> {t.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
