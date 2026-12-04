/** A date field (the day of an ISO timestamp), saved on change; clearing it saves null. Used for a task's and a milestone's due date. */
export function DateInput({ value, onSave, label }: { value: string | null; onSave: (day: string | null) => void; label?: string }) {
  return <input type="date" className="inline-input" aria-label={label} value={value?.slice(0, 10) ?? ""} onChange={(e) => onSave(e.target.value || null)} />;
}
