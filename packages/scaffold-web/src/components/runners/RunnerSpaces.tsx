import type { RunnerDTO } from "../../api";
import { Icon } from "../../util";

interface Props {
  runner: Pick<RunnerDTO, "name" | "spaces">;
  /** The spaces that can be assigned (the overview's, not archived). */
  spaces: readonly { key: string; name: string }[];
  /** Admins assign and unassign (RUN-3); everyone else sees the list. */
  admin: boolean;
  busy: boolean;
  onAssign: (space: string) => void;
  onUnassign: (space: string) => void;
}

/**
 * A runner's spaces (runner.md §4): it works only in these. Admins assign one from the spaces it
 * doesn't have yet and unassign one; a task in them is released by moving it to To Do (D73), so there
 * is no release control here.
 */
export function RunnerSpaces({ runner, spaces, admin, busy, onAssign, onUnassign }: Props) {
  const assigned = new Set(runner.spaces.map((s) => s.key));
  const free = spaces.filter((s) => !assigned.has(s.key));
  return (
    <section className="settings-section runner-spaces">
      <h2>Spaces</h2>
      <p className="settings-help">
        {runner.name} claims ready tasks in these spaces. Release a task to it by moving the task to To Do.
      </p>
      {runner.spaces.length === 0 ? (
        <p className="settings-help small">No spaces yet{admin ? "" : "; an admin assigns them"}.</p>
      ) : (
        <ul className="runner-space-list">
          {runner.spaces.map((s) => (
            <li key={s.key} className={`chip runner-space${s.archived ? " archived" : ""}`}>
              <b>{s.key}</b> {s.name}
              {s.archived && <span className="muted"> (archived)</span>}
              {admin && (
                <button className="icon-btn" disabled={busy} title={`Unassign ${s.key}`} aria-label={`Unassign ${s.key}`} onClick={() => onUnassign(s.key)}>
                  <Icon name="x" size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {admin && free.length > 0 && (
        <div className="runner-space-add">
          <select
            value=""
            disabled={busy}
            aria-label="Assign a space"
            onChange={(e) => {
              if (e.target.value) onAssign(e.target.value);
            }}
          >
            <option value="">Assign a space…</option>
            {free.map((s) => (
              <option key={s.key} value={s.key}>
                {s.key} · {s.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}
