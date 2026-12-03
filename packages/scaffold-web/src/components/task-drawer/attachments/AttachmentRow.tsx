import { useState, type DragEvent, type KeyboardEvent } from "react";
import type { TaskAttachment } from "../../../api";
import { linkHref } from "../../../links";
import { attachmentIcon, attachmentName, thumbnailUrl } from "../../../task-attachments";
import { Icon, timeAgo } from "../../../util";

/** The drag type of a row being reordered, so the drawer's file drop zone ignores it. */
const ROW = "application/x-scaffold-attachment";

interface Props {
  attachment: TaskAttachment;
  index: number;
  count: number;
  /** Opens a file attached directly in the preview; docs open through their link. */
  onPreview: (assetId: string) => void;
  onRemove: () => void;
  /** Moves the row at `from` to `to`. */
  onMove: (from: number, to: number) => void;
}

/** One attachment: thumbnail or icon, title, note, who added it; drag (or Alt+↑/↓) to reorder. */
export function AttachmentRow({ attachment: a, index, count, onPreview, onRemove, onMove }: Props) {
  const [over, setOver] = useState(false);
  const thumb = thumbnailUrl(a);
  const name = attachmentName(a);
  const assetId = a.kind === "asset" && !a.missing ? /^asset:\/\/(ast_[0-9a-z]+)$/.exec(a.uri)?.[1] : undefined;
  const href = a.missing ? null : linkHref(a.uri);
  const isRow = (e: DragEvent) => [...e.dataTransfer.types].includes(ROW);

  const onKey = (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    onMove(index, e.key === "ArrowUp" ? Math.max(0, index - 1) : Math.min(count - 1, index + 1));
  };

  return (
    <li
      className={`attachment ${a.missing ? "missing" : ""} ${over ? "drop-over" : ""}`}
      draggable={count > 1}
      onDragStart={(e) => {
        e.dataTransfer.setData(ROW, String(index));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!isRow(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!isRow(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        onMove(Number(e.dataTransfer.getData(ROW)), index);
      }}
      onKeyDown={onKey}
    >
      {count > 1 && (
        <span className="attachment-grip" title="Drag to reorder (or Alt+↑/↓)" aria-hidden>
          <Icon name="grip" size={14} />
        </span>
      )}
      <span className="attachment-thumb">{thumb ? <img src={thumb} alt="" loading="lazy" draggable={false} /> : <Icon name={attachmentIcon(a)} size={18} />}</span>
      <div className="attachment-main">
        {a.missing ? (
          <span className="attachment-title" title={a.uri}>
            {name} <span className="muted small">(no longer exists)</span>
          </span>
        ) : (
          <a
            className="attachment-title"
            href={href ?? undefined}
            title={a.uri}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onClick={(e) => {
              if (!assetId || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onPreview(assetId);
            }}
          >
            {name}
          </a>
        )}
        {a.note && <span className="attachment-note">{a.note}</span>}
        <span className="attachment-meta muted small">
          {a.kind === "asset" ? (a.media_type ?? "file") : a.kind} · {a.created_by} · {timeAgo(a.created_at)}
        </span>
      </div>
      <button className="icon-btn attachment-remove" title="Remove from this task (the doc or file itself stays)" aria-label={`Remove ${name}`} onClick={onRemove}>
        <Icon name="x" size={14} />
      </button>
    </li>
  );
}
