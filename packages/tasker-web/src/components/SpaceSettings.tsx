import { useEffect, useState } from "react";
import { api, ApiError, AuthRequired, type SpaceDTO, type StatusDTO } from "../api";
import { Icon } from "../util";
import { DeleteStatusDialog } from "./space-settings/DeleteStatusDialog";
import { NewStatus } from "./space-settings/NewStatus";
import { SpaceForm } from "./space-settings/SpaceForm";
import { StatusRow } from "./space-settings/StatusRow";

const message = (e: unknown) => (e instanceof ApiError ? (e.hint ? `${e.message} ${e.hint}` : e.message) : String((e as Error)?.message ?? e));

interface Props {
  spaceKey: string;
  /** Bumped when anything changes (including by agents); reloads the space. */
  tick: number;
  /** Call after a change so the overview, sidebar and board pick it up. */
  onChanged: () => void;
  onAuthRequired: () => void;
}

/** Space settings (TASKER-5): name, description, archiving, and the space's workflow statuses. */
export function SpaceSettings({ spaceKey, tick, onChanged, onAuthRequired }: Props) {
  const [space, setSpace] = useState<SpaceDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<{ status: StatusDTO; count: number } | null>(null);

  useEffect(() => {
    api.space(spaceKey).then(setSpace, (e) => (e instanceof AuthRequired ? onAuthRequired() : setError(message(e))));
  }, [spaceKey, tick]);

  /** Runs one change; the server answers with the updated space. */
  const apply = async (fn: () => Promise<SpaceDTO>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      setSpace(await fn());
      onChanged();
      return true;
    } catch (e) {
      if (e instanceof AuthRequired) onAuthRequired();
      else setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!space) return error ? <div className="banner error">{error}</div> : <div className="empty small">Loading…</div>;

  const statuses = space.statuses;
  const move = (index: number, delta: number) => {
    const order = statuses.map((s) => s.id);
    const [id] = order.splice(index, 1);
    order.splice(index + delta, 0, id!);
    return apply(() => api.reorderStatuses(space.key, order));
  };

  const remove = async (status: StatusDTO) => {
    setError(null);
    try {
      setSpace(await api.deleteStatus(space.key, status.id));
      onChanged();
    } catch (e) {
      const count = e instanceof ApiError ? (e.details as { tasks_using_status?: number } | undefined)?.tasks_using_status : undefined;
      if (count) setDeleting({ status, count });
      else if (e instanceof AuthRequired) onAuthRequired();
      else setError(message(e));
    }
  };

  return (
    <div className="settings">
      {error && (
        <div className="banner error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {space.archived && (
        <div className="banner">
          This space is archived: it's hidden from the sidebar and from agents' overview.{" "}
          <button className="btn small" disabled={busy} onClick={() => apply(() => api.updateSpace(space.key, { archived: false }))}>
            Unarchive
          </button>
        </div>
      )}

      <section className="settings-section">
        <h2>Space</h2>
        <SpaceForm key={`${space.id}:${space.name}:${space.description ?? ""}`} space={space} busy={busy} onSave={(patch) => apply(() => api.updateSpace(space.key, patch))} />
      </section>

      <section className="settings-section">
        <h2>Statuses</h2>
        <p className="settings-help">
          The workflow, in board order. Every status belongs to a category, which agents rely on (for example <code>"done"</code> picks the first done status). Keep at least
          one To do, In progress and Done status. Descriptions tell people and agents what a status means.
        </p>
        <div className="status-rows">
          {statuses.map((s, i) => (
            <StatusRow
              key={`${s.id}:${s.name}:${s.category}:${s.color}:${s.description ?? ""}`}
              status={s}
              busy={busy}
              first={i === 0}
              last={i === statuses.length - 1}
              onUpdate={(patch) => apply(() => api.updateStatus(space.key, s.id, patch))}
              onMove={(delta) => move(i, delta)}
              onDelete={() => remove(s)}
            />
          ))}
        </div>
        <NewStatus busy={busy} onAdd={(input) => apply(() => api.createStatus(space.key, input))} />
      </section>

      {!space.archived && (
        <section className="settings-section danger-zone">
          <h2>Archive</h2>
          <p className="settings-help">Archiving hides the space from the sidebar and from agents' overview. Its tasks and refs stay intact, and you can unarchive it here later.</p>
          <button className="btn" disabled={busy} onClick={() => apply(() => api.updateSpace(space.key, { archived: true }))}>
            <Icon name="archive" size={14} /> Archive {space.key}
          </button>
        </section>
      )}

      {deleting && (
        <DeleteStatusDialog
          status={deleting.status}
          count={deleting.count}
          others={statuses.filter((s) => s.id !== deleting.status.id)}
          onClose={() => setDeleting(null)}
          onConfirm={async (moveTo) => {
            if (await apply(() => api.deleteStatus(space.key, deleting.status.id, moveTo))) setDeleting(null);
          }}
        />
      )}
    </div>
  );
}
