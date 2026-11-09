import { useEffect, useState } from "react";
import { api, ApiError, AuthRequired, type SpaceDTO, type StatusCategory, type StatusDTO } from "../api";
import { CATEGORY_COLOR, CATEGORY_LABEL, Icon } from "../util";

const CATEGORIES = Object.keys(CATEGORY_LABEL) as StatusCategory[];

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

function SpaceForm({ space, busy, onSave }: { space: SpaceDTO; busy: boolean; onSave: (patch: { name?: string; description?: string | null }) => Promise<boolean> }) {
  const [name, setName] = useState(space.name);
  const [description, setDescription] = useState(space.description ?? "");
  const dirty = name.trim() !== space.name || description.trim() !== (space.description ?? "");
  return (
    <form
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && name.trim()) onSave({ name: name.trim(), description: description.trim() || null });
      }}
    >
      <label className="field">
        <span>Key</span>
        <input value={space.key} disabled title="The key is fixed because task refs (e.g. WEB-12) use it." />
      </label>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea
          rows={3}
          value={description}
          placeholder="What this space is for. Agents read this before putting work here."
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <div>
        <button className="btn primary" disabled={busy || !dirty || !name.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

type StatusPatch = { name?: string; category?: StatusCategory; color?: string | null; description?: string | null };

function StatusRow({
  status,
  busy,
  first,
  last,
  onUpdate,
  onMove,
  onDelete,
}: {
  status: StatusDTO;
  busy: boolean;
  first: boolean;
  last: boolean;
  onUpdate: (patch: StatusPatch) => Promise<boolean>;
  onMove: (delta: number) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(status.name);
  const [description, setDescription] = useState(status.description ?? "");
  const [color, setColor] = useState(status.color ?? CATEGORY_COLOR[status.category]);

  // The native colour picker fires on every drag step; save once it settles.
  useEffect(() => {
    if (color === (status.color ?? CATEGORY_COLOR[status.category])) return;
    const t = setTimeout(() => onUpdate({ color }), 400);
    return () => clearTimeout(t);
  }, [color]);

  const saveName = () => {
    if (!name.trim()) setName(status.name);
    else if (name.trim() !== status.name) onUpdate({ name: name.trim() }).then((ok) => ok || setName(status.name));
  };
  const saveDescription = () => {
    if (description.trim() !== (status.description ?? "")) onUpdate({ description: description.trim() || null });
  };

  return (
    <div className="status-row">
      <div className="status-order">
        <button className="icon-btn" title="Move up" disabled={busy || first} onClick={() => onMove(-1)}>
          <Icon name="up" size={14} />
        </button>
        <button className="icon-btn" title="Move down" disabled={busy || last} onClick={() => onMove(1)}>
          <Icon name="down" size={14} />
        </button>
      </div>
      <input className="status-color" type="color" title="Colour" value={color} onChange={(e) => setColor(e.target.value)} />
      <div className="status-fields">
        <div className="status-line">
          <input
            className="status-name"
            aria-label="Status name"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <select aria-label="Category" value={status.category} disabled={busy} onChange={(e) => onUpdate({ category: e.target.value as StatusCategory })}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
        <textarea
          className="status-desc"
          aria-label="Status description"
          rows={1}
          value={description}
          placeholder="What this status means, e.g. who moves tasks in or out of it"
          onChange={(e) => setDescription(e.target.value)}
          onBlur={saveDescription}
        />
      </div>
      <button className="icon-btn danger" title={`Delete "${status.name}"`} disabled={busy} onClick={onDelete}>
        <Icon name="trash" size={14} />
      </button>
    </div>
  );
}

function NewStatus({ busy, onAdd }: { busy: boolean; onAdd: (input: { name: string; category: StatusCategory; description?: string }) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<StatusCategory>("in_progress");
  return (
    <form
      className="status-new"
      onSubmit={async (e) => {
        e.preventDefault();
        if (name.trim() && (await onAdd({ name: name.trim(), category }))) setName("");
      }}
    >
      <Icon name="plus" size={14} />
      <input placeholder="New status name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <select aria-label="Category for new status" value={category} onChange={(e) => setCategory(e.target.value as StatusCategory)}>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </select>
      <button className="btn" disabled={busy || !name.trim()}>
        Add status
      </button>
    </form>
  );
}

function DeleteStatusDialog({
  status,
  count,
  others,
  onClose,
  onConfirm,
}: {
  status: StatusDTO;
  count: number;
  others: StatusDTO[];
  onClose: () => void;
  onConfirm: (moveTo: string) => Promise<void>;
}) {
  const [moveTo, setMoveTo] = useState((others.find((s) => s.category === status.category) ?? others[0])?.id ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onConfirm(moveTo);
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>Delete "{status.name}"?</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <p className="settings-help">
          {count} task{count === 1 ? " is" : "s are"} in this status (archived ones included). Choose where to move {count === 1 ? "it" : "them"}.
        </p>
        <label className="field">
          <span>Move tasks to</span>
          <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({CATEGORY_LABEL[s.category]})
              </option>
            ))}
          </select>
        </label>
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary danger" disabled={busy || !moveTo}>
            Move tasks and delete
          </button>
        </footer>
      </form>
    </div>
  );
}
