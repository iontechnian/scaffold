import type { FieldDTO, FieldValue, Overview, SpaceDTO, TaskSummary } from "../api";
import { Avatar, Icon, PriorityFlag, timeAgo } from "../util";
import { taskDueDay } from "../due-day";
import { PrCardBadge } from "./github/PrCardBadge";
import { columnsFor } from "./Board";

interface Props {
  tasks: TaskSummary[];
  space?: SpaceDTO;
  actors: Overview["actors"];
  onOpen: (ref: string) => void;
}

export function ListView({ tasks, space, actors, onOpen }: Props) {
  const kinds = new Map(actors.map((a) => [a.id, a]));
  const fields = space?.fields ?? [];
  const groups = columnsFor(space)
    .map((c) => ({ ...c, items: tasks.filter(c.match) }))
    .filter((g) => g.items.length);

  if (!groups.length) return <div className="empty small">No tasks here yet.</div>;

  return (
    <div className="listview">
      {groups.map((g) => (
        <section key={g.key} className="group">
          <header className="group-head">
            <span className="status-pill" style={{ background: g.color }}>
              {g.label}
            </span>
            <span className="column-count">{g.items.length}</span>
          </header>
          <table>
            <thead>
              <tr>
                <th className="w-ref">ID</th>
                <th>Name</th>
                <th className="w-who">Assignees</th>
                <th className="w-prio">Priority</th>
                <th className="w-due">Due</th>
                {fields.map((f) => (
                  <th key={f.id} className="w-field" title={f.description ?? undefined}>
                    {f.name}
                  </th>
                ))}
                <th className="w-upd">Updated</th>
              </tr>
            </thead>
            <tbody>
              {g.items.map((t) => {
                const due = taskDueDay(t);
                return (
                  <tr key={t.id} onClick={() => onOpen(t.ref)}>
                    <td className="ref">{t.ref}</td>
                    <td>
                      <div className="row-title">
                        {t.parent_ref && <Icon name="sub" size={12} />}
                        <span>{t.title}</span>
                        {t.lease_owner && <span className="pulse" title={`${t.lease_owner} is working on this`} />}
                        {t.blocked && (
                          <span className="chip blocked">
                            <Icon name="lock" size={11} /> Blocked
                          </span>
                        )}
                        {t.subtasks_total > 0 && (
                          <span className="chip">
                            {t.subtasks_total - t.subtasks_open}/{t.subtasks_total}
                          </span>
                        )}
                        {t.checklist && (
                          <span className={`chip checklist-chip ${t.checklist.done === t.checklist.total ? "complete" : ""}`} title="Checklist items done">
                            ☑ {t.checklist.done}/{t.checklist.total}
                          </span>
                        )}
                        {t.pr_summary && <PrCardBadge summary={t.pr_summary} />}
                        {t.tags.map((tag) => (
                          <span key={tag} className="chip tag">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <span className="avatars">
                        {t.assignees.map((a) => (
                          <Avatar key={a} id={a} kind={kinds.get(a)?.kind} name={kinds.get(a)?.display_name} size={20} />
                        ))}
                      </span>
                    </td>
                    <td>
                      <PriorityFlag priority={t.priority} showLabel />
                    </td>
                    <td className={due?.overdue ? "overdue" : ""} title={due ? `Due ${due.title}` : undefined}>{due?.label ?? ""}</td>
                    {fields.map((f) => (
                      <td key={f.id} className={`field-cell${f.type === "number" ? " num" : ""}`}>
                        {formatFieldValue(f, t.fields?.[f.name])}
                      </td>
                    ))}
                    <td className="muted">{timeAgo(t.updated_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

/** Custom field value for a table cell (TASKER-14). */
function formatFieldValue(f: FieldDTO, v: FieldValue | undefined): string {
  if (v === undefined) return "";
  if (f.type === "date") return new Date(String(v).length === 10 ? `${v}T00:00:00` : String(v)).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return String(v);
}
