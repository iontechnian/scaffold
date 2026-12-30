import { useState, type FormEvent } from "react";
import { useDropdown } from "../../../hooks/useDropdown";
import { specReady, tasksBlockText, type TaskListSpec } from "../../../task-blocks";
import { FilterFields } from "./task-list/FilterFields";
import { TaskPicker } from "./task-list/TaskPicker";

interface Props {
  /** The draft's text, so the new block's id is one no block on the page uses. */
  content: string;
  /** The block's text, to put in at the cursor. */
  onInsert: (block: string) => void;
  onAuthRequired: () => void;
}

const emptyFilter = (title?: string): TaskListSpec => ({ kind: "filter", title, status: [], tags: [], priority: [], includeClosed: false });

/**
 * The page editor's Insert task list (docs.md §10.5, DOCS-21): a title, then either a filter (a saved
 * view, space, list, status, priority, tags, assignee) or tasks picked by ref or title, written as a
 * ```` ```tasks ```` block with a fresh `id` and put in at the cursor as one undoable change. After
 * that the text is the source of truth: the cursor in the block shows its YAML to edit.
 */
export function InsertTaskList({ content, onInsert, onAuthRequired }: Props) {
  const { ref, onKeyDown, run } = useDropdown();
  const [spec, setSpec] = useState<TaskListSpec>(() => emptyFilter());
  // The form is drawn only while open: it reads the overview and views when it opens, and a closed
  // <details> would still leave its fields in the page's accessibility tree.
  const [open, setOpen] = useState(false);
  const ready = specReady(spec);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    const text = tasksBlockText(spec, content);
    setSpec(emptyFilter());
    run(() => onInsert(text));
  };
  const setKind = (kind: TaskListSpec["kind"]) => {
    if (kind === spec.kind) return;
    setSpec(kind === "ids" ? { kind: "ids", title: spec.title, ids: [] } : emptyFilter(spec.title));
  };
  const tab = (kind: TaskListSpec["kind"], label: string) => (
    <button type="button" role="tab" aria-selected={spec.kind === kind} className={spec.kind === kind ? "on" : ""} onClick={() => setKind(kind)}>
      {label}
    </button>
  );

  return (
    <details className="dropdown insert-diagram insert-task-list" ref={ref} onKeyDown={onKeyDown} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn" title="Add a live list of tasks to this page, at the cursor">
        Insert task list
      </summary>
      {open && (
        <form className="menu insert-diagram-form insert-task-list-form" onSubmit={submit} aria-label="New task list">
          <label className="small">
            List title
            <input autoFocus value={spec.title ?? ""} maxLength={200} placeholder="e.g. Open UI work (optional)" onChange={(e) => setSpec({ ...spec, title: e.target.value })} />
          </label>
          <div className="segmented" role="tablist" aria-label="List tasks by">
            {tab("filter", "Filter")}
            {tab("ids", "Pick tasks")}
          </div>
          {spec.kind === "filter" ? (
            <FilterFields spec={spec} onChange={setSpec} onAuthRequired={onAuthRequired} />
          ) : (
            <TaskPicker ids={spec.ids} onChange={(ids) => setSpec({ ...spec, ids })} onAuthRequired={onAuthRequired} />
          )}
          <div className="insert-diagram-actions">
            <button type="button" className="btn" onClick={() => run(() => setSpec(emptyFilter()))}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!ready} title={ready ? undefined : "Pick tasks, or choose at least one filter"}>
              Insert
            </button>
          </div>
        </form>
      )}
    </details>
  );
}
