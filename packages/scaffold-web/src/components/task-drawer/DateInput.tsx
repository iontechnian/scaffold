import { useEffect, useState } from "react";
import { isCompleteDay } from "../../date-input";

/**
 * A date field (the day of an ISO timestamp); clearing it saves null. Used for a task's and a milestone's
 * due date. While a year is being typed the browser reports partial dates ("0002-12-20"), so only a
 * complete date is saved; an incomplete one is dropped when the field loses focus.
 */
export function DateInput({ value, onSave, label }: { value: string | null; onSave: (day: string | null) => void; label?: string }) {
  const stored = value?.slice(0, 10) ?? "";
  const [draft, setDraft] = useState(stored);
  useEffect(() => setDraft(stored), [stored]);
  const change = (day: string) => {
    setDraft(day);
    if (day === "") {
      if (stored !== "") onSave(null);
    } else if (isCompleteDay(day) && day !== stored) onSave(day);
  };
  return <input type="date" className="inline-input" aria-label={label} value={draft} onChange={(e) => change(e.target.value)} onBlur={() => draft !== "" && !isCompleteDay(draft) && setDraft(stored)} />;
}
