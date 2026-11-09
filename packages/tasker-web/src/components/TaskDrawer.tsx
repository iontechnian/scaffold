import { useEffect, useState, type ReactNode } from "react";
import { api, type CommentKind, type FieldDTO, type FieldValue, type Overview, type Priority, type TaskDetail, type TaskLink } from "../api";
import { Avatar, CATEGORY_COLOR, Icon, Markdown, PriorityFlag, timeAgo } from "../util";
import { ActivityRow } from "./ActivityFeed";
import { Checklist } from "./Checklist";

interface Props {
  taskRef: string;
  overview: Overview;
  tick: number;
  onClose: () => void;
  onOpen: (ref: string) => void;
  onChanged: () => void;
}

const COMMENT_KINDS: CommentKind[] = ["comment", "progress", "question", "decision", "result"];

export function TaskDrawer({ taskRef, overview, tick, onClose, onOpen, onChanged }: Props) {
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"comments" | "activity">("comments");

  useEffect(() => {
    api.task(taskRef).then(
      (t) => {
        setTask(t);
        setError(null);
      },
      (e) => setError(e.message),
    );
  }, [taskRef, tick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !(e.target instanceof HTMLTextAreaElement) && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = async (patch: Parameters<typeof api.updateTask>[1]) => {
    if (!task) return;
    try {
      setTask(await api.updateTask(task.ref, { ...patch, expected_version: task.version }));
      setError(null);
      onChanged();
    } catch (e: any) {
      setError(e.hint ? `${e.message} ${e.hint}` : e.message);
      api.task(taskRef).then(setTask);
    }
  };

  const space = overview.spaces.find((s) => s.key === task?.space);
  const kinds = new Map(overview.actors.map((a) => [a.id, a]));

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" aria-label={`Task ${taskRef}`}>
        <header className="drawer-head">
          <span className="ref">{taskRef}</span>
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
                <input
                  type="date"
                  className="inline-input"
                  value={task.due_at?.slice(0, 10) ?? ""}
                  onChange={(e) => update({ due_at: e.target.value || null })}
                />
              </Prop>
              <Prop label="List">
                <select className="inline-input" value={task.list_id} onChange={(e) => update({ list: e.target.value })}>
                  {space?.lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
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

            {space && space.fields.length > 0 && (
              <Section title="Fields">
                <dl className="props">
                  {space.fields.map((f) => (
                    <Prop key={f.id} label={f.name}>
                      <FieldInput field={f} value={task.fields?.[f.name]} onSave={(v) => update({ fields: { [f.name]: v } })} />
                    </Prop>
                  ))}
                </dl>
              </Section>
            )}

            {task.metadata && Object.keys(task.metadata).length > 0 && (
              <Section title="Metadata">
                <pre className="metadata">{JSON.stringify(task.metadata, null, 2)}</pre>
              </Section>
            )}

            <div className="tabs">
              <button className={tab === "comments" ? "on" : ""} onClick={() => setTab("comments")}>
                Comments <span className="count">{task.comments.length}</span>
              </button>
              <button className={tab === "activity" ? "on" : ""} onClick={() => setTab("activity")}>
                Activity
              </button>
            </div>
            {tab === "comments" ? (
              <div className="comments">
                {task.comments.map((c) => (
                  <div key={c.id} className={`comment kind-${c.kind}`}>
                    <div className="comment-head">
                      <Avatar id={c.author} kind={c.author_kind} size={22} />
                      <b title={c.author}>{kinds.get(c.author)?.display_name || c.author}</b>
                      {c.via && <span className="via">via {c.via}</span>}
                      {c.kind !== "comment" && <span className={`kind-badge ${c.kind}`}>{c.kind}</span>}
                      <time title={new Date(c.created_at).toLocaleString()}>{timeAgo(c.created_at)}</time>
                    </div>
                    <Markdown text={c.body} />
                  </div>
                ))}
                <CommentComposer
                  onPost={async (body, kind) => {
                    await api.addComment(task.ref, body, kind);
                    onChanged();
                  }}
                />
              </div>
            ) : (
              <ul className="activity-list">
                {[...task.recent_activity].reverse().map((e) => (
                  <ActivityRow key={e.id} entry={e} kind={kinds.get(e.actor)?.kind} name={kinds.get(e.actor)?.display_name} />
                ))}
              </ul>
            )}
          </div>
        )}
      </aside>
    </>
  );
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function LinkList({ links, onOpen }: { links: TaskLink[]; onOpen: (ref: string) => void }) {
  return (
    <ul className="links">
      {links.map((l) => (
        <li key={l.ref} onClick={() => onOpen(l.ref)} className={l.status_category === "done" || l.status_category === "cancelled" ? "closed" : ""}>
          <span className="dot" style={{ background: CATEGORY_COLOR[l.status_category] }} title={l.status} />
          <span className="ref">{l.ref}</span>
          <span className="truncate">{l.title}</span>
          <span className="muted small">{l.status}</span>
        </li>
      ))}
    </ul>
  );
}

function EditableTitle({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      className="title-input"
      rows={1}
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ""))}
      onBlur={() => draft.trim() && draft !== value && onSave(draft.trim())}
      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
    />
  );
}

function EditableMarkdown({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <div className="md-edit">
        <textarea autoFocus rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="row-end">
          <button className="btn" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              onSave(draft);
              setEditing(false);
            }}
          >
            Save
          </button>
        </div>
      </div>
    );
  }
  return (
    <div
      className="md-view"
      onDoubleClick={() => {
        setDraft(value);
        setEditing(true);
      }}
    >
      {value ? <Markdown text={value} /> : <span className="muted">No description.</span>}
      <button
        className="btn ghost small edit-btn"
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
      >
        Edit
      </button>
    </div>
  );
}

function ChipEditor({
  items,
  suggestions,
  render,
  onAdd,
  onRemove,
  placeholder,
}: {
  items: string[];
  suggestions?: string[];
  render?: (item: string) => ReactNode;
  onAdd: (v: string) => void;
  onRemove: (v: string) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  const listId = `dl-${placeholder.replace(/\s/g, "")}`;
  return (
    <div className="chip-editor">
      {items.map((i) => (
        <span key={i} className="chip removable">
          {render ? render(i) : i}
          <button title="Remove" onClick={() => onRemove(i)}>
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) onAdd(draft.trim());
          setDraft("");
        }}
      >
        <input className="chip-input" list={suggestions ? listId : undefined} value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} />
        {suggestions && (
          <datalist id={listId}>
            {suggestions.filter((s) => !items.includes(s)).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}
      </form>
    </div>
  );
}

function AddSubtask({ onAdd }: { onAdd: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState("");
  return (
    <form
      className="add-sub"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft.trim()) return;
        await onAdd(draft.trim());
        setDraft("");
      }}
    >
      <Icon name="plus" size={13} />
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add subtask" />
    </form>
  );
}

function CommentComposer({ onPost }: { onPost: (body: string, kind: CommentKind) => Promise<void> }) {
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<CommentKind>("comment");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await onPost(body.trim(), kind);
      setBody("");
      setKind("comment");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="composer">
      <textarea
        rows={3}
        placeholder="Write a comment… (markdown, Ctrl+Enter to send)"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && submit()}
      />
      <div className="row-end">
        <select value={kind} onChange={(e) => setKind(e.target.value as CommentKind)}>
          {COMMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <button className="btn primary" disabled={busy || !body.trim()} onClick={submit}>
          Comment
        </button>
      </div>
    </div>
  );
}

/** Editor for one custom field value (TASKER-14): the input matches the field type; empty clears it. */
function FieldInput({ field, value, onSave }: { field: FieldDTO; value: FieldValue | undefined; onSave: (v: string | number | null) => void }) {
  const current = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const title = field.description ?? undefined;

  if (field.type === "select") {
    return (
      <select className="inline-input" title={title} value={current} onChange={(e) => onSave(e.target.value || null)}>
        <option value="">—</option>
        {(field.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === "date") {
    return <input type="date" className="inline-input" title={title} value={current.slice(0, 10)} onChange={(e) => onSave(e.target.value || null)} />;
  }
  const commit = () => {
    const v = draft.trim();
    if (v === current) return;
    onSave(v === "" ? null : field.type === "number" ? Number(v) : v);
  };
  return (
    <input
      type={field.type === "number" ? "number" : "text"}
      step="any"
      className="inline-input field-input"
      title={title}
      placeholder="Empty"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
