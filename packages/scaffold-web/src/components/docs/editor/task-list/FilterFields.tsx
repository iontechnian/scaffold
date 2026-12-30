import { useEffect, useState } from "react";
import { api, type Overview, type Priority, type ViewDTO } from "../../../../api";
import { failureMessage } from "../../../../api-failure";
import { allLists } from "../../../../space-lists";
import type { TaskListSpec } from "../../../../task-blocks";
import { CATEGORY_LABEL } from "../../../../util";

type FilterSpec = Extract<TaskListSpec, { kind: "filter" }>;

interface Props {
  spec: FilterSpec;
  onChange: (spec: FilterSpec) => void;
  onAuthRequired: () => void;
}

const PRIORITIES: Priority[] = ["urgent", "high", "normal", "low"];
const CATEGORIES = Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[];

const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
const words = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean);

/**
 * Insert > Task list's filter (docs.md §10.5): a saved view to start from, a space and one of its
 * lists, statuses (the space's, or the categories without one), tags, an assignee and priorities,
 * from the overview and the saved views, read when the form opens.
 */
export function FilterFields({ spec, onChange, onAuthRequired }: Props) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [views, setViews] = useState<ViewDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tags, setTags] = useState(spec.tags.join(", "));
  useEffect(() => {
    let live = true;
    Promise.all([api.overview(), api.views()]).then(
      ([o, v]) => {
        if (!live) return;
        setOverview(o);
        setViews(v);
      },
      (e: unknown) => live && setError(failureMessage(e, onAuthRequired)),
    );
    return () => {
      live = false;
    };
  }, []);
  const space = overview?.spaces.find((s) => s.key === spec.space);
  const set = (patch: Partial<FilterSpec>) => onChange({ ...spec, ...patch });
  const statuses = space ? space.statuses.map((s) => s.name) : CATEGORIES;

  return (
    <div className="task-list-filter">
      {error && <div className="banner error small">{error}</div>}
      <label className="small">
        Saved view
        <select value={spec.view ?? ""} onChange={(e) => set({ view: e.target.value || undefined })}>
          <option value="">None</option>
          {views.map((v) => (
            <option key={v.id} value={v.space ? `${v.space}/${v.name}` : v.name}>
              {v.space ? `${v.space} · ${v.name}` : v.name}
            </option>
          ))}
        </select>
      </label>
      <div className="task-list-row">
        <label className="small">
          Space
          <select value={spec.space ?? ""} onChange={(e) => set({ space: e.target.value || undefined, list: undefined, status: [] })}>
            <option value="">Any</option>
            {overview?.spaces.map((s) => (
              <option key={s.key} value={s.key}>
                {s.key} · {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          List
          <select value={spec.list ?? ""} disabled={!space} onChange={(e) => set({ list: e.target.value || undefined })}>
            <option value="">Any</option>
            {allLists(space).map((l) => (
              <option key={l.id} value={l.name}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="task-list-checks small">
        <legend>Status</legend>
        {statuses.map((s) => (
          <label key={s}>
            <input type="checkbox" checked={spec.status.includes(s)} onChange={() => set({ status: toggle(spec.status, s) })} />
            {space ? s : CATEGORY_LABEL[s as keyof typeof CATEGORY_LABEL]}
          </label>
        ))}
      </fieldset>
      <fieldset className="task-list-checks small">
        <legend>Priority</legend>
        {PRIORITIES.map((p) => (
          <label key={p}>
            <input type="checkbox" checked={spec.priority.includes(p)} onChange={() => set({ priority: toggle(spec.priority, p) })} />
            {p}
          </label>
        ))}
      </fieldset>
      <div className="task-list-row">
        <label className="small">
          Tags
          <input value={tags} placeholder="ui, docs" onChange={(e) => {
              setTags(e.target.value);
              set({ tags: words(e.target.value) });
            }} />
        </label>
        <label className="small">
          Assignee
          <input value={spec.assignee ?? ""} placeholder="me, or an id" list="task-list-actors" onChange={(e) => set({ assignee: e.target.value || undefined })} />
          <datalist id="task-list-actors">
            <option value="me" />
            {overview?.actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.display_name ?? a.id}
              </option>
            ))}
          </datalist>
        </label>
      </div>
      <label className="small task-list-inline">
        <input type="checkbox" checked={spec.includeClosed} onChange={(e) => set({ includeClosed: e.target.checked })} />
        Include done and cancelled tasks
      </label>
    </div>
  );
}
