import { useState } from "react";
import type { Overview, SpaceDTO, StatusCategory, TaskSummary } from "../api";
import { Avatar, CATEGORY_COLOR, CATEGORY_LABEL, Icon, PriorityFlag } from "../util";
import { taskDueDay } from "../due-day";
import { PrCardBadge } from "./github/PrCardBadge";

export interface Column {
  key: string;
  label: string;
  color: string;
  /** Value sent as `status` when a card is dropped here. */
  value: string;
  match: (t: TaskSummary) => boolean;
}

export function columnsFor(space?: SpaceDTO): Column[] {
  if (space) {
    return space.statuses.map((s) => ({
      key: s.id,
      label: s.name,
      color: s.color ?? CATEGORY_COLOR[s.category],
      value: s.name,
      match: (t) => t.space === space.key && t.status === s.name,
    }));
  }
  return (Object.keys(CATEGORY_LABEL) as StatusCategory[]).map((c) => ({
    key: c,
    label: CATEGORY_LABEL[c],
    color: CATEGORY_COLOR[c],
    value: c,
    match: (t) => t.status_category === c,
  }));
}

interface Props {
  tasks: TaskSummary[];
  space?: SpaceDTO;
  actors: Overview["actors"];
  onOpen: (ref: string) => void;
  onMove: (ref: string, status: string) => void;
}

export function Board({ tasks, space, actors, onOpen, onMove }: Props) {
  const [over, setOver] = useState<string | null>(null);
  const columns = columnsFor(space);
  const kinds = new Map(actors.map((a) => [a.id, a]));

  return (
    <div className="board">
      {columns.map((col) => {
        const items = tasks.filter(col.match);
        return (
          <section
            key={col.key}
            className={`column ${over === col.key ? "drop" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(col.key);
            }}
            onDragLeave={() => setOver((o) => (o === col.key ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const ref = e.dataTransfer.getData("text/plain");
              const task = tasks.find((t) => t.ref === ref);
              if (task && !col.match(task)) onMove(ref, col.value);
            }}
          >
            <header className="column-head">
              <span className="dot" style={{ background: col.color }} />
              <span className="column-title">{col.label}</span>
              <span className="column-count">{items.length}</span>
            </header>
            <div className="cards">
              {items.map((t) => (
                <Card key={t.id} task={t} kinds={kinds} onOpen={onOpen} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Card({ task: t, kinds, onOpen }: { task: TaskSummary; kinds: Map<string, Overview["actors"][number]>; onOpen: (ref: string) => void }) {
  const due = taskDueDay(t);
  const closed = t.status_category === "done" || t.status_category === "cancelled";
  return (
    <article
      className={`card ${closed ? "closed" : ""} ${t.lease_owner ? "working" : ""}`}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/plain", t.ref)}
      onClick={() => onOpen(t.ref)}
    >
      <div className="card-top">
        <span className="ref">{t.ref}</span>
        {t.parent_ref && (
          <span className="parent" title={`Subtask of ${t.parent_ref}`}>
            <Icon name="sub" size={11} /> {t.parent_ref}
          </span>
        )}
        <span className="spacer" />
        <PriorityFlag priority={t.priority} />
      </div>
      <div className="card-title">{t.title}</div>
      {t.lease_owner && (
        <div className="lease">
          <span className="pulse" /> {t.lease_owner} is working on this
        </div>
      )}
      <div className="card-meta">
        {t.blocked && (
          <span className="chip blocked" title="Waiting on dependencies">
            <Icon name="lock" size={11} /> Blocked
          </span>
        )}
        {t.subtasks_total > 0 && (
          <span className="chip" title="Subtasks done">
            <Icon name="check" size={11} /> {t.subtasks_total - t.subtasks_open}/{t.subtasks_total}
          </span>
        )}
        {t.checklist && (
          <span className={`chip checklist-chip ${t.checklist.done === t.checklist.total ? "complete" : ""}`} title="Checklist items done">
            ☑ {t.checklist.done}/{t.checklist.total}
          </span>
        )}
        {t.pr_summary && <PrCardBadge summary={t.pr_summary} />}
        {due && <span className={`chip ${due.overdue ? "overdue" : ""}`} title={`Due ${due.title}`}>{due.label}</span>}
        {t.tags.slice(0, 3).map((tag) => (
          <span key={tag} className="chip tag">
            {tag}
          </span>
        ))}
        <span className="spacer" />
        <span className="avatars">
          {t.assignees.map((a) => (
            <Avatar key={a} id={a} kind={kinds.get(a)?.kind} name={kinds.get(a)?.display_name} size={20} />
          ))}
        </span>
      </div>
    </article>
  );
}
