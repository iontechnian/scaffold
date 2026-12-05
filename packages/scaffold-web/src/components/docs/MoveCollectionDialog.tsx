import { useState } from "react";
import { api, type CollectionDTO, type SpaceDTO } from "../../api";
import { failureMessage } from "../../api-failure";
import { initialChoice, offeredChoice, spaceTargets, toSpace } from "../../collection-moves";
import { Icon } from "../../util";

interface Props {
  collection: CollectionDTO;
  /** The listed spaces, with their folders. */
  spaces: SpaceDTO[];
  onClose: () => void;
  onChanged: () => void;
  onAuthRequired: () => void;
}

/**
 * Moves a collection to another space (SCAFF-7), at its root or into one of its folders; from "No space"
 * too. The server takes it out of its old folder (decisions.md D59 (5)). A refusal shows the server's
 * message and hint here; an expired session asks for sign-in instead. The choice is kept to the spaces
 * and folders it offers: it starts on the first space, keeps it while a refresh adds or reorders spaces,
 * and falls back to the first one only when the chosen space is no longer offered (SCAFF-13).
 */
export function MoveCollectionDialog({ collection: c, spaces, onClose, onChanged, onAuthRequired }: Props) {
  const targets = spaceTargets(c, spaces);
  const [chosen, setChosen] = useState(() => initialChoice(targets));
  const { spaceKey, folderId } = offeredChoice(targets, chosen.spaceKey, chosen.folderId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const folders = targets.find((s) => s.key === spaceKey)?.folders ?? [];
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.updateCollection(c.key, toSpace(spaceKey, folderId || undefined));
            onChanged();
            onClose();
          } catch (err) {
            setError(failureMessage(err, onAuthRequired));
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2>Move {c.name} to a space</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        {targets.length ? (
          <>
            <label className="field">
              <span>Space</span>
              <select
                autoFocus
                value={spaceKey}
                onChange={(e) => setChosen({ spaceKey: e.target.value, folderId: "" })}
              >
                {targets.map((s) => (
                  <option key={s.id} value={s.key}>
                    {s.name} ({s.key})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Folder</span>
              <select value={folderId} onChange={(e) => setChosen({ spaceKey, folderId: e.target.value })} disabled={!folders.length}>
                <option value="">{folders.length ? "None (the space's root)" : "This space has no folders"}</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <p className="dialog-note">There is no other space to move it to. Create one with the "+" beside Spaces.</p>
        )}
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !spaceKey}>
            Move
          </button>
        </footer>
      </form>
    </div>
  );
}
