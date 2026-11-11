import { useState } from "react";
import { api, ApiError, type SpaceDTO, type StatusDTO } from "../../api";
import { DeleteStatusDialog } from "./DeleteStatusDialog";
import { NewStatus } from "./NewStatus";
import { StatusRow } from "./StatusRow";

/** Runs one change and reports whether it succeeded; `then` receives the server's answer (see SpaceSettings). */
export type Apply = <T>(fn: () => Promise<T>, then?: (result: T) => void) => Promise<boolean>;

/** The Statuses section of space settings: the workflow in board order, with add, edit, reorder and delete. */
export function StatusList({ space, busy, apply, onError }: { space: SpaceDTO; busy: boolean; apply: Apply; onError: (e: unknown) => void }) {
  const [deleting, setDeleting] = useState<{ status: StatusDTO; count: number } | null>(null);
  const statuses = space.statuses;

  const move = (index: number, delta: number) => {
    const order = statuses.map((s) => s.id);
    const [id] = order.splice(index, 1);
    order.splice(index + delta, 0, id!);
    return apply(() => api.reorderStatuses(space.key, order));
  };

  /** Deleting a status in use fails with a count; then the dialog asks where to move its tasks. */
  const remove = async (status: StatusDTO) => {
    let updated: SpaceDTO;
    try {
      updated = await api.deleteStatus(space.key, status.id);
    } catch (e) {
      const count = e instanceof ApiError ? (e.details as { tasks_using_status?: number } | undefined)?.tasks_using_status : undefined;
      if (count) setDeleting({ status, count });
      else onError(e);
      return;
    }
    await apply(async () => updated); // nothing was in use: show the updated space and refresh the workspace
  };

  return (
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
    </section>
  );
}
