// Filter bar for the board and list views (TASKER-6).
import { useEffect, useRef, useState } from "react";
import type { Overview, Priority, SpaceDTO, ViewDTO } from "../api";
import { hasFilters, type UiFilters } from "../filters";
import { activeFolder } from "../folder-filter";
import { FolderFilter } from "./FolderFilter";
import { CATEGORY_LABEL, Icon, PRIORITY_COLOR } from "../util";

const PRIORITIES: Priority[] = ["urgent", "high", "normal", "low"];

interface Props {
  filters: UiFilters;
  onChange: (patch: Partial<UiFilters>) => void;
  overview: Overview | null;
  /** Set on a space board: statuses come from the space, otherwise categories are offered. */
  space?: SpaceDTO;
  /** A list of the space is open (the folder select hides then). */
  listOpen?: boolean;
  /** "My tasks" fixes the assignee to the viewer. */
  mine: boolean;
  knownTags: string[];
  activeView?: ViewDTO;
  modified: boolean;
  onSave: () => void;
  onUpdate: () => void;
  onClear: () => void;
}

export function FilterBar({ filters, onChange, overview, space, listOpen = false, mine, knownTags, activeView, modified, onSave, onUpdate, onClear }: Props) {
  const statusOptions = space
    ? space.statuses.map((s) => ({ value: s.name, label: s.name }))
    : (Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[]).map((c) => ({ value: c, label: CATEGORY_LABEL[c] }));
  const filtered = hasFilters(filters, activeFolder(space, listOpen, filters.folder));
  const active = filtered || mine;

  return (
    <div className="filterbar" role="toolbar" aria-label="Filters">
      <Icon name="filter" size={14} />
      <FolderFilter space={space} listOpen={listOpen} value={filters.folder} onChange={(folder) => onChange({ folder })} />
      {mine ? (
        <span className="filter-fixed">Assignee: me</span>
      ) : (
        <select className={`filter-select ${filters.assignee ? "on" : ""}`} aria-label="Assignee" value={filters.assignee ?? ""} onChange={(e) => onChange({ assignee: e.target.value || undefined })}>
          <option value="">Any assignee</option>
          <option value="me">Me</option>
          <option value="none">Unassigned</option>
          {overview?.actors.map((a) => (
            <option key={a.id} value={a.id}>
              {a.display_name || a.id}
              {a.kind === "agent" ? " (agent)" : ""}
            </option>
          ))}
        </select>
      )}

      <MultiSelect label="Status" options={statusOptions} value={filters.status} onChange={(status) => onChange({ status })} />

      <div className="prio-filter" role="group" aria-label="Priority">
        {PRIORITIES.map((p) => {
          const on = filters.priority.includes(p);
          return (
            <button
              key={p}
              className={`prio-toggle ${on ? "on" : ""}`}
              aria-pressed={on}
              title={`Priority: ${p}`}
              onClick={() => onChange({ priority: on ? filters.priority.filter((x) => x !== p) : [...filters.priority, p] })}
            >
              <span className="dot" style={{ background: PRIORITY_COLOR[p] }} />
              {p[0]!.toUpperCase() + p.slice(1)}
            </button>
          );
        })}
      </div>

      <TagFilter value={filters.tags} known={knownTags} onChange={(tags) => onChange({ tags })} />

      <label className="toggle" title="Only open, unblocked tasks with no open subtasks">
        <input type="checkbox" checked={filters.ready} onChange={(e) => onChange({ ready: e.target.checked })} />
        Ready
      </label>
      <label className="toggle" title="Show done and cancelled tasks">
        <input type="checkbox" checked={filters.closed} onChange={(e) => onChange({ closed: e.target.checked })} />
        Closed
      </label>

      <span className="spacer" />
      {(filtered || activeView) && (
        <button className="btn ghost small" onClick={onClear}>
          Clear
        </button>
      )}
      {activeView && modified && (
        <button className="btn small" onClick={onUpdate} title={`Save these filters into "${activeView.name}"`}>
          Update view
        </button>
      )}
      {active && (!activeView || modified) && (
        <button className="btn small primary" onClick={onSave}>
          Save as view
        </button>
      )}
    </div>
  );
}

function MultiSelect({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const lower = value.map((v) => v.toLowerCase());
  const summary = value.length === 0 ? `Any ${label.toLowerCase()}` : value.length === 1 ? value[0] : `${label}: ${value.length}`;
  return (
    <details className="dropdown" ref={ref}>
      <summary className={`filter-select ${value.length ? "on" : ""}`} aria-label={label}>
        {summary}
      </summary>
      <div className="menu">
        {options.map((o) => {
          const on = lower.includes(o.value.toLowerCase());
          return (
            <label key={o.value} className="menu-item">
              <input
                type="checkbox"
                checked={on}
                onChange={() => onChange(on ? value.filter((v) => v.toLowerCase() !== o.value.toLowerCase()) : [...value, o.value])}
              />
              {o.label}
            </label>
          );
        })}
        {value.length > 0 && (
          <button className="menu-item clear" onClick={() => onChange([])}>
            Clear
          </button>
        )}
      </div>
    </details>
  );
}

function TagFilter({ value, known, onChange }: { value: string[]; known: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim().toLowerCase().replace(/\s+/g, "-");
    if (t && !value.includes(t)) onChange([...value, t]);
    setDraft("");
  };
  return (
    <div className="chip-editor tag-filter">
      {value.map((t) => (
        <span key={t} className="chip tag removable">
          #{t}
          <button aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>
            <Icon name="x" size={10} />
          </button>
        </span>
      ))}
      <input
        className="chip-input"
        list="filter-tags"
        placeholder={value.length ? "+ tag" : "Tags"}
        aria-label="Filter by tag"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
      />
      <datalist id="filter-tags">
        {known
          .filter((t) => !value.includes(t))
          .map((t) => (
            <option key={t} value={t} />
          ))}
      </datalist>
    </div>
  );
}
