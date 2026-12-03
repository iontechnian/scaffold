import type { DocPage } from "../../../api";
import { timeAgo } from "../../../util";
import { DiffView } from "./DiffView";
import { diffLines } from "./line-diff";

interface Props {
  /** The version the edit started from, and the doc as it is now. */
  base: DocPage;
  latest: DocPage;
  /** True when a save was refused; false when the newer version was only noticed while editing. */
  refused: boolean;
  onLoadTheirs: () => void;
  onClose: () => void;
}

/**
 * Someone else changed the page since this edit started: what they changed (the version the edit
 * started from against the current one), and the way on, loading their version while the person's
 * own text stays on screen to copy back in. Nothing is overwritten.
 */
export function ConflictPanel({ base, latest, refused, onLoadTheirs, onClose }: Props) {
  return (
    <section className="conflict" role="alert">
      <h2>{refused ? "Not saved: this page changed while you were editing" : "This page has changed since you started editing"}</h2>
      <p>
        {latest.updated_by} saved version {latest.version} {timeAgo(latest.updated_at)} (you started from version {base.version}).
        {refused ? " Your text is still here." : " Saving now would be refused."} Load their version to edit on top of it; your text stays beside it to copy
        from.
      </p>
      {latest.title !== base.title && (
        <p className="small">
          Title: <del>{base.title}</del> → <ins>{latest.title}</ins>
        </p>
      )}
      <h3>Their changes</h3>
      <DiffView diff={diffLines(base.content ?? "", latest.content ?? "")} />
      <div className="conflict-actions">
        <button className="btn primary" onClick={onLoadTheirs}>
          Load their version
        </button>
        {!refused && (
          <button className="btn" onClick={onClose}>
            Not now
          </button>
        )}
      </div>
    </section>
  );
}
