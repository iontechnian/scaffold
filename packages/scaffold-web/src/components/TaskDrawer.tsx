import { useEffect, useRef, useState } from "react";
import { api, type Overview, type Priority, type TaskDetail } from "../api";
import { withEvidenceOverride } from "../evidence-gate";
import { useFileDrop } from "../hooks/useFileDrop";
import { allLists } from "../space-lists";
import { attachFiles } from "../task-attachments/attachment-uploads";
import { Avatar, CATEGORY_COLOR, Icon, PriorityFlag, timeAgo } from "../util";
import { Checklist } from "./Checklist";
import { PullRequests } from "./github/PullRequests";
import { TaskRuns } from "./runners/TaskRuns";
import { AddSubtask } from "./task-drawer/AddSubtask";
import { Attachments } from "./task-drawer/Attachments";
import { ChipEditor } from "./task-drawer/ChipEditor";
import { DateInput } from "./task-drawer/DateInput";
import { EditableMarkdown } from "./task-drawer/EditableMarkdown";
import { EditableTitle } from "./task-drawer/EditableTitle";
import { EvidenceList } from "./task-drawer/evidence/EvidenceList";
import { LinkList } from "./task-drawer/LinkList";
import { Prop } from "./task-drawer/Prop";
import { Section } from "./task-drawer/Section";
import { TaskConversation } from "./task-drawer/TaskConversation";
import { TaskFields } from "./task-drawer/TaskFields";

interface Props {
  taskRef: string;
  overview: Overview;
  tick: number;
  onClose: () => void;
  onOpen: (ref: string) => void;
  /** Called once per mount, when the first loaded task's ref differs from the form it was opened by (a task://tsk_... link), to show the ref in the URL. The drawer keeps taskRef as it was opened. */
  onResolved: (ref: string) => void;
  onChanged: () => void;
  /** Called when a request finds the session expired, so the app asks for sign-in. */
  onAuthRequired?: () => void;
}

export function TaskDrawer({ taskRef, overview, tick, onClose, onOpen, onResolved, onChanged, onAuthRequired }: Props) {
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.task(taskRef).then(
      (t) => {
        setTask(t);
        setError(null);
      },
      (e) => setError(e.message),
    );
  }, [taskRef, tick]);

  const reported = useRef(false);
  useEffect(() => {
    if (!task || reported.current) return;
    reported.current = true;
    if (task.ref !== taskRef) onResolved(task.ref);
  }, [task, taskRef, onResolved]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !(e.target instanceof HTMLTextAreaElement) && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = async (patch: Parameters<typeof api.updateTask>[1]) => {
    if (!task) return;
    try {
      // A move to review may hit the space's evidence gate; the person can override it (TASKER-38).
      const saved = await withEvidenceOverride((override) => api.updateTask(task.ref, { ...patch, expected_version: task.version, ...(override && { override_evidence: true }) }));
      if (!saved) return;
      setTask(saved);
      setError(null);
      onChanged();
    } catch (e: any) {
      setError(e.hint ? `${e.message} ${e.hint}` : e.message);
      api.task(taskRef).then(setTask);
    }
  };

  // Files dropped anywhere on the drawer are uploaded and attached to the task (Attachments).
  const drop = useFileDrop((files) => task && void attachFiles(`task://${task.id}`, files, onChanged), !!task);

  const space = overview.spaces.find((s) => s.key === task?.space);
  const kinds = new Map(overview.actors.map((a) => [a.id, a]));

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" aria-label={`Task ${task?.ref ?? taskRef}`} {...drop.handlers}>
        {drop.dragging && <div className="drawer-drop">Drop to attach to {task?.ref}</div>}
        <header className="drawer-head">
          <span className="ref">{task?.ref ?? taskRef}</span>
          {task?.parent && (
            <button className="link small" onClick={() => onOpen(task.parent!.ref)}>
              ↑ {task.parent.ref} {task.parent.title}
            </button>
          )}
          <span className="spacer" />
          {task && (
            <button className="icon-btn" title={task.archived ? "Unarchive" : "Archive"} onClick={() => update({ archived: !task.archived })}>
              <Icon name="archive" />
            </button>
          )}
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>

        {error && <div className="banner error">{error}</div>}
        {!task ? (
          <div className="drawer-body">
            <span className="spinner" />
          </div>
        ) : (
          <div className="drawer-body">
            {task.archived && <div className="banner">This task is archived.</div>}
            <EditableTitle value={task.title} onSave={(title) => update({ title })} />

            {task.lease && (
              <div className="lease big">
                <span className="pulse" />
                <b>{task.lease.owner}</b>&nbsp;is working on this · lease until {new Date(task.lease.expires_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </div>
            )}

            <dl className="props">
              <Prop label="Status">
                <span className="status-select">
                  <span className="dot" style={{ background: space?.statuses.find((s) => s.name === task.status)?.color ?? CATEGORY_COLOR[task.status_category] }} />
                  <select value={task.status} onChange={(e) => update({ status: e.target.value })}>
                    {space?.statuses.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </span>
              </Prop>
              <Prop label="Priority">
                <span className="status-select">
                  <PriorityFlag priority={task.priority} />
                  <select value={task.priority ?? "none"} onChange={(e) => update({ priority: e.target.value as Priority | "none" })}>
                    {["urgent", "high", "normal", "low", "none"].map((p) => (
                      <option key={p} value={p}>
                        {p[0]!.toUpperCase() + p.slice(1)}
                      </option>
                    ))}
                  </select>
                </span>
              </Prop>
              <Prop label="Assignees">
                <ChipEditor
                  items={task.assignees}
                  suggestions={overview.actors.map((a) => a.id)}
                  render={(a) => (
                    <>
                      <Avatar id={a} kind={kinds.get(a)?.kind} name={kinds.get(a)?.display_name} size={18} /> {kinds.get(a)?.display_name || a}
                    </>
                  )}
                  onAdd={(a) => update({ add_assignees: [a] })}
                  onRemove={(a) => update({ remove_assignees: [a] })}
                  placeholder="Add assignee"
                />
              </Prop>
              <Prop label="Tags">
                <ChipEditor items={task.tags} onAdd={(t) => update({ add_tags: [t] })} onRemove={(t) => update({ remove_tags: [t] })} placeholder="Add tag" />
              </Prop>
              <Prop label="Due">
                <DateInput value={task.due_at} onSave={(due_at) => update({ due_at })} />
              </Prop>
              <Prop label="List">
                <select className="inline-input" value={task.list_id} onChange={(e) => update({ list: e.target.value })}>
                  {allLists(space).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                  {!allLists(space).some((l) => l.id === task.list_id) && (
                    <option value={task.list_id} disabled>
                      {task.list} (archived)
                    </option>
                  )}
                </select>
              </Prop>
              <Prop label="Created">
                <span className="muted">
                  {task.created_by} · {timeAgo(task.created_at)}
                </span>
              </Prop>
            </dl>

            <Section title="Description">
              <EditableMarkdown value={task.description ?? ""} onSave={(description) => update({ description })} />
            </Section>

            <Attachments subject={`task://${task.id}`} attachments={task.attachments} onChanged={onChanged} onError={setError} />

            <PullRequests task={task} github={space?.github} onChanged={onChanged} onAuthRequired={onAuthRequired} />

            <TaskRuns task={task} tick={tick} onAuthRequired={onAuthRequired} />

            <Checklist taskRef={task.ref} items={task.checklist} actors={overview.actors} onChanged={onChanged} onError={setError} />

            <Section title={`Subtasks${task.subtasks.length ? ` · ${task.subtasks.filter((s) => s.status_category === "done").length}/${task.subtasks.length}` : ""}`}>
              <LinkList links={task.subtasks} onOpen={onOpen} />
              <AddSubtask
                onAdd={async (title) => {
                  await api.createTasks({ parent: task.ref, tasks: [{ title }] });
                  onChanged();
                }}
              />
            </Section>

            {(task.depends_on.length > 0 || task.blocking.length > 0) && (
              <Section title="Dependencies">
                {task.depends_on.length > 0 && (
                  <>
                    <div className="sublabel">Waiting on</div>
                    <LinkList links={task.depends_on} onOpen={onOpen} />
                  </>
                )}
                {task.blocking.length > 0 && (
                  <>
                    <div className="sublabel">Blocking</div>
                    <LinkList links={task.blocking} onOpen={onOpen} />
                  </>
                )}
              </Section>
            )}

            {space && <TaskFields fields={space.fields} values={task.fields} onSave={(name, v) => update({ fields: { [name]: v } })} />}

            {task.metadata && Object.keys(task.metadata).length > 0 && (
              <Section title="Metadata">
                <pre className="metadata">{JSON.stringify(task.metadata, null, 2)}</pre>
              </Section>
            )}

            <EvidenceList task={task} actors={kinds} onChanged={onChanged} />

            <TaskConversation task={task} actors={kinds} onChanged={onChanged} />
          </div>
        )}
      </aside>
    </>
  );
}
