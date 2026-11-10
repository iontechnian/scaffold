import { useEffect, useState } from "react";
import { api, type FieldDTO } from "../../api";
import { FieldRow } from "./FieldRow";
import { NewField } from "./NewField";
import type { Apply } from "./StatusList";

/**
 * The Fields section of space settings (TASKER-25): the space's custom field definitions.
 * Loaded here rather than from SpaceDTO.fields because settings also show archived fields, on request.
 */
export function FieldList({ spaceKey, tick, busy, apply, onError }: { spaceKey: string; tick: number; busy: boolean; apply: Apply; onError: (e: unknown) => void }) {
  const [fields, setFields] = useState<FieldDTO[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    api.listFields(spaceKey, showArchived).then(setFields, onError);
  }, [spaceKey, tick, showArchived]);

  if (!fields) return null;

  /** Replaces one definition with the server's answer (the page also reloads the list through `tick`). */
  const put = (updated: FieldDTO) => setFields((fs) => fs?.map((f) => (f.id === updated.id ? updated : f)) ?? null);

  /** Moves a field one step and renumbers the list's positions so ties (fields created with the same position) can't swallow the move. */
  const move = (index: number, delta: number) => {
    const order = [...fields];
    const [f] = order.splice(index, 1);
    order.splice(index + delta, 0, f!);
    return apply(
      async () => {
        for (const [i, field] of order.entries()) if (field.position !== i) await api.updateField(spaceKey, field.id, { position: i });
        return order.map((field, i) => ({ ...field, position: i }));
      },
      (next) => setFields(next),
    );
  };

  return (
    <section className="settings-section">
      <h2>Fields</h2>
      <p className="settings-help">
        Typed custom fields tasks in this space can carry: text, number, select (one of a fixed list of options) or date. A field's type can't be changed.
        Archiving a field hides it from tasks and agents but keeps its stored values; restore it here later.
      </p>
      {fields.length === 0 ? (
        <p className="settings-help">No {showArchived ? "" : "active "}fields yet.</p>
      ) : (
        <div className="status-rows">
          {fields.map((f, i) => (
            <FieldRow
              key={`${f.id}:${f.name}:${f.description ?? ""}:${f.archived}`}
              field={f}
              busy={busy}
              first={i === 0}
              last={i === fields.length - 1}
              onUpdate={(patch) => apply(() => api.updateField(spaceKey, f.id, patch), put)}
              onMove={(delta) => move(i, delta)}
            />
          ))}
        </div>
      )}
      <label className="settings-toggle">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived fields
      </label>
      <NewField busy={busy} onAdd={(input) => apply(() => api.createField(spaceKey, input), (created) => setFields((fs) => [...(fs ?? []), created]))} />
    </section>
  );
}
