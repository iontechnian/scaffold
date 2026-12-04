import { useState } from "react";
import { api, type ListDTO, type UpdateListInput } from "../../api";
import { milestoneDue } from "../../milestone-due";
import { Icon } from "../../util";
import { MilestonePanel } from "./MilestonePanel";
import { MilestoneProgressBar } from "./MilestoneProgressBar";

interface Props {
  list: ListDTO;
  /** Reload after a change, so the header and the sidebar show it. */
  onChanged: () => void;
}

/**
 * The header above a milestone list's board (SCAFF-3): its name, due date (overdue in the warning
 * colour) and progress; the disclosure opens a panel with its description and due date to edit.
 */
export function MilestoneHeader({ list, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const due = list.due_at ? milestoneDue(list.due_at) : null;
  const save = (patch: Omit<UpdateListInput, "list">) => {
    setError(null);
    api.updateList(list.id, patch).then(onChanged, (e) => setError(String(e.hint ? `${e.message} ${e.hint}` : (e.message ?? e))));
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
      {open && <MilestonePanel list={list} onSave={save} />}
    </section>
  );
}
