import { useRef, type DragEvent } from "react";
import { useFileDrop } from "../../../hooks/useFileDrop";
import type { DraftAsset } from "../../../task-evidence/evidence-draft";
import { Icon } from "../../../util";

interface Props {
  label: string;
  assets: DraftAsset[];
  onFiles: (files: File[]) => void;
  onChange: (assets: DraftAsset[]) => void;
}

/**
 * One list of screenshots in the add-evidence form (a before/after side, or an images section): the
 * uploaded files with a caption each, and a button or a drop to add more. A drop here is kept from
 * the drawer, which would otherwise attach the files to the task.
 */
export function AssetListEditor({ label, assets, onFiles, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const drop = useFileDrop(onFiles);
  // Stop each drag event here, so the drawer's own drop zone neither lights up nor takes the files.
  const keep = (h: (e: DragEvent) => void) => (e: DragEvent) => {
    e.stopPropagation();
    h(e);
  };
  return (
    <div
      className={`evidence-asset-editor ${drop.dragging ? "dragging" : ""}`}
      onDragEnter={keep(drop.handlers.onDragEnter)}
      onDragOver={keep(drop.handlers.onDragOver)}
      onDragLeave={keep(drop.handlers.onDragLeave)}
      onDrop={keep(drop.handlers.onDrop)}
    >
      <div className="evidence-side-head">{label}</div>
      {assets.map((a, i) => (
        <div key={`${a.uri}-${i}`} className="evidence-asset-row">
          {a.media_type.startsWith("video/") ? <video src={a.content_url} preload="metadata" muted /> : <img src={a.content_url} alt={a.name} />}
          <input
            value={a.caption}
            placeholder={`Caption for ${a.name}`}
            aria-label={`Caption for ${a.name}`}
            maxLength={500}
            onChange={(e) => onChange(assets.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))}
          />
          <button type="button" className="icon-btn" title={`Remove ${a.name}`} onClick={() => onChange(assets.filter((_, j) => j !== i))}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
      <button type="button" className="btn ghost small" onClick={() => input.current?.click()}>
        <Icon name="up" size={13} /> {assets.length ? "Add more" : "Add images"} <span className="muted">or drop here</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
