import type { MouseEvent } from "react";
import type { StatusCategory } from "../../api";
import { followLink, linkHref } from "../../links";
import { readRoute, routeHash, writeRoute, type Route } from "../../route";
import { taskBlockRoute, taskBlockSummary, type TaskBlockView } from "../../task-blocks";
import { defaultFilters } from "../../filters";
import { Avatar, CATEGORY_COLOR, PriorityFlag } from "../../util";

interface Props {
  /** The block resolved, or null while its first read is on the way. */
  view: TaskBlockView | null;
  /** Its fence's text, shown under an error so the reader sees what was written. */
  source: string;
}

const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** "Open as a list": the board's list view filtered like the block, as a link (so it can open in a new tab too). */
function OpenAsList({ route }: { route: Partial<Route> }) {
  const href = routeHash({ view: "all", mode: "board", filters: defaultFilters(), ...route });
  return (
    <a
      className="task-block-open small"
      href={href}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        writeRoute({ ...readRoute(), ...route });
      }}
    >
      Open as a list
    </a>
  );
}

/**
 * A tasks block drawn on a page (docs.md §10.5, DOCS-21): its title and count, "Open as a list" for a
 * filter the board can show, and a compact table like the list view's (ref, title, status pill,
 * assignees, priority); a row opens the task drawer over the page. Refs that name no task, and a
 * filter that fails (an unknown space or status), show in place, with the hint.
 */
export function TaskListBlock({ view, source }: Props) {
  const route = view && !view.problem ? taskBlockRoute(view.filter, view.tasks) : null;
  const open = (ref: string) => followLink(`task://${ref}`);
  return (
    <section className="task-block" aria-label={view?.title ?? "Task list"}>
      <header className="task-block-head">
        <span className="task-block-title">{view?.title ?? "Tasks"}</span>
        {view && !view.problem && <span className="muted small">{taskBlockSummary(view)}</span>}
        {route && <OpenAsList route={route} />}
      </header>
      {!view && <div className="muted small task-block-note">Loading tasks…</div>}
      {view?.problem && (
        <div className="task-block-problem" role="alert">
          <div className="banner error small">
            {view.problem.message}
            {view.problem.hint && <span className="task-block-hint"> {view.problem.hint}</span>}
          </div>
          <pre className="task-block-source">{source}</pre>
        </div>
      )}
      {view && !view.problem && !view.tasks.length && !view.missing.length && <div className="muted small task-block-note">No tasks match.</div>}
      {!!view?.tasks.length && (
        <div className="listview task-block-list">
          <table>
            <tbody>
              {view.tasks.map((t) => (
                <tr key={t.ref} className="task-block-row" onClick={() => open(t.ref)}>
                  <td className="ref">
                    <a
                      href={linkHref(`task://${t.ref}`) ?? "#"}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (plainClick(e) && open(t.ref)) e.preventDefault();
                      }}
                    >
                      {t.ref}
                    </a>
                  </td>
                  <td>
                    <div className="task-block-name">
                      <span>{t.title}</span>
                      {t.archived && <span className="chip">archived</span>}
                    </div>
                  </td>
                  <td className="w-status">
                    <span className="status-pill" style={{ background: CATEGORY_COLOR[t.status_category as StatusCategory] ?? CATEGORY_COLOR.todo }}>
                      {t.status}
                    </span>
                  </td>
                  <td className="w-who">
                    <div className="avatars">
                      {t.assignees.map((a) => (
                        <Avatar key={a} id={a} />
                      ))}
                    </div>
                  </td>
                  <td className="w-prio">
                    <PriorityFlag priority={(t.priority as Parameters<typeof PriorityFlag>[0]["priority"]) ?? null} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!view?.missing.length && (
        <div className="task-block-missing small" role="note">
          Not found: {view.missing.join(", ")}
        </div>
      )}
    </section>
  );
}
