import { useState } from "react";
import { api, type ListDTO, type UpdateListInput } from "../../api";
import { dueDay } from "../../due-day";
import { Icon } from "../../util";
import { MilestonePanel } from "./MilestonePanel";
import { MilestoneProgressBar } from "./MilestoneProgressBar";

interface Props {
  list: ListDTO;
  /** The live refresh's counter (attachments reread on it). */
  tick: number;
  /** Reload after a change, so the header and the sidebar show it. */
  onChanged: () => void;
}

/**
 * The header above a milestone list's board (SCAFF-3): its name, due date (overdue in the warning
 * colour) and progress; the disclosure opens a panel with its description and due date to edit,
 * and its attachments (SCAFF-9).
 */
export function MilestoneHeader({ list, tick, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  // Kept with the list it was raised for, so another list's header never shows it (the caller also keys the header by list).
  const [raised, setRaised] = useState<{ list: string; message: string } | null>(null);
  const error = raised?.list === list.id ? raised.message : null;
  const setError = (message: string | null) => setRaised(message === null ? null : { list: list.id, message });
  const due = list.due_at ? dueDay(list.due_at) : null;
  const fail = (e: any) => setError(String(e.hint ? `${e.message} ${e.hint}` : (e.message ?? e)));
  const save = (patch: Omit<UpdateListInput, "list">) => {
    setError(null);
    api.updateList(list.id, patch).then(onChanged, fail);
  };
  return (
    <section className={`milestone ${open ? "open" : ""}`} aria-label={`Milestone ${list.name}`}>
      <div className="milestone-head">
        <button className="milestone-toggle" aria-expanded={open} onClick={() => setOpen(!open)} title={open ? "Hide details" : "Show details"}>
          <span className="milestone-chevron">
            <Icon name="chevron" size={14} />
          </span>
          <Icon name="flag" size={15} />
          <span className="milestone-name truncate">{list.name}</span>
        </button>
        {due ? (
          <span className={`milestone-due ${due.overdue ? "overdue" : ""}`} title={due.title}>
            {due.overdue ? "Overdue · " : "Due "}
            {due.label}
          </span>
        ) : (
          <span className="milestone-due muted">No due date</span>
        )}
        {list.progress && <MilestoneProgressBar progress={list.progress} />}
      </div>
      {error && <div className="banner error" onClick={() => setError(null)}>{error}</div>}
      {open && <MilestonePanel list={list} tick={tick} onSave={save} onError={setError} />}
    </section>
  );
}
