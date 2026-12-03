import { useEffect, useRef, useState } from "react";
import { api, type AssetDTO } from "../../../api";
import { followLink } from "../../../links";
import { Icon } from "../../../util";
import { AssetView } from "../../docs/AssetView";

/** A file attached to the task, shown over the drawer in Docs' viewer; Esc or a click outside closes it. */
export function AssetPreview({ id, onClose }: { id: string; onClose: () => void }) {
  const [asset, setAsset] = useState<AssetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  // Focused once when it opens (for Esc), not on every render: a live tick mustn't take focus from video controls or a selection.
  useEffect(() => overlay.current?.focus(), []);
  useEffect(() => {
    let live = true;
    api.asset(id).then(
      (a) => live && setAsset(a),
      (e) => live && setError(e.hint ? `${e.message} ${e.hint}` : e.message),
    );
    return () => {
      live = false;
    };
  }, [id]);

  return (
    <div
      className="overlay attachment-preview"
      tabIndex={-1}
      ref={overlay}
      onMouseDown={onClose}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // closes the preview, not the drawer
        onClose();
      }}
    >
      <div className="attachment-preview-box" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={asset ? (asset.title ?? asset.filename) : "File"}>
        <header>
          <h2 className="truncate">{asset ? (asset.title ?? asset.filename) : "Loading…"}</h2>
          <button className="btn ghost small" onClick={() => followLink(`asset://${id}`)}>
            Open in Docs
          </button>
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        {error ? <div className="banner error">{error}</div> : asset ? <AssetView asset={asset} /> : <span className="spinner" />}
      </div>
    </div>
  );
}
