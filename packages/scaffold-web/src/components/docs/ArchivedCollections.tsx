import { useEffect, useRef, useState } from "react";
import { api, ApiError, AuthRequired, type CollectionDTO } from "../../api";
import { Icon } from "../../util";
import { archivedCollections, collectionPlace } from "./archived-collections";

interface Props {
  /** The live tick: archived collections are refetched with everything else (an agent may archive or restore one). */
  tick: number;
  /** Reloads the workspace (sidebar trees, All docs) after a restore. */
  onChanged: () => void;
  onError: (message: string) => void;
  onAuthRequired: () => void;
}

/**
 * All docs' "Archived collections" toggle and, when open, each archived collection with where it
 * comes back and a Restore button (SCAFF-12). Restoring reloads the workspace, so the collection
 * reappears in its space's tree and in All docs without a page reload.
 */
export function ArchivedCollections({ tick, onChanged, onError, onAuthRequired }: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CollectionDTO[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Keys of the collections being restored: each Restore button stays disabled until its own request ends. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  /** Counts restores started and finished: a listing fetched before the latest of these may still show a restored row, so it is dropped. */
  const restores = useRef(0);
  const fail = (e: unknown) => {
    if (e instanceof AuthRequired) return onAuthRequired();
    onError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error).message ?? e));
  };

  useEffect(() => {
    if (!open) return;
    let live = true;
    const started = restores.current;
    api.collections(true).then(
      (all) => {
        if (!live || started !== restores.current) return;
        setItems(archivedCollections(all));
        setFailed(false);
      },
      (e) => {
        if (!live) return;
        setFailed(true);
        fail(e);
      },
    );
    return () => {
      live = false;
    };
  }, [open, tick]);

  const done = (key: string) =>
    setBusy((keys) => {
      const next = new Set(keys);
      next.delete(key);
      return next;
    });

  const restore = (c: CollectionDTO) => {
    restores.current++;
    setBusy((keys) => new Set(keys).add(c.key));
    api.updateCollection(c.key, { archived: false }).then(
      () => {
        restores.current++;
        setItems((list) => list?.filter((x) => x.key !== c.key) ?? null);
        done(c.key);
        onChanged();
      },
      (e) => (done(c.key), fail(e)),
    );
  };

  return (
    <section className="archived-collections">
      <button className="btn ghost small archived-collections-toggle" aria-expanded={open} onClick={() => (setFailed(false), setOpen((v) => !v))}>
        <Icon name="archive" size={13} /> {open ? "Hide archived collections" : "Archived collections"}
      </button>
      {open && !items && !failed && <div className="muted small">Loading…</div>}
      {open && !items && failed && <div className="muted small">Couldn't load archived collections.</div>}
      {open && items && !items.length && <div className="muted small">No archived collections.</div>}
      {open && !!items?.length && (
        <ul className="archived-collection-list">
          {items.map((c) => (
            <li key={c.id} className="archived-collection">
              <Icon name="book" size={15} />
              <span className="archived-collection-name">
                <span className="truncate">{c.name}</span>
                <span className="muted small truncate">
                  <code>{c.uri}</code> · returns to {collectionPlace(c)}
                </span>
              </span>
              <button className="btn small" disabled={busy.has(c.key)} title={`Restore collection ${c.name}`} aria-label={`Restore collection ${c.name}`} onClick={() => restore(c)}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
