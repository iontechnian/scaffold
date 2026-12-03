import { useState, type DragEvent, type KeyboardEvent } from "react";
import type { TaskAttachment } from "../../../api";
import { linkHref } from "../../../links";
import { attachmentIcon, attachmentName, thumbnailUrl } from "../../../task-attachments/attachment-display";
import { Icon, timeAgo } from "../../../util";

/** The drag type of a row being reordered (its data is the row's attachment id), so the drawer's file drop zone ignores it. */
const ROW = "application/x-scaffold-attachment";

interface Props {
  attachment: TaskAttachment;
  /** The rows above and below, which Alt+Up/Down swap it with. */
  previousId?: string;
  nextId?: string;
  count: number;
  /** Opens a file attached directly in the preview; docs open through their link. */
  onPreview: (assetId: string) => void;
  onRemove: () => void;
  /** Moves the attachment `id` to the place `target` has (by id, so a list re-sorted meanwhile doesn't move the wrong one). */
  onMove: (id: string, target: string) => void;
}

/** One attachment: thumbnail or icon, title, note, who added it; drag (or Alt+↑/↓) to reorder. */
export function AttachmentRow({ attachment: a, previousId, nextId, count, onPreview, onRemove, onMove }: Props) {
  const [over, setOver] = useState(false);
  const thumb = thumbnailUrl(a);
  const name = attachmentName(a);
  const assetId = a.kind === "asset" && !a.missing ? /^asset:\/\/(ast_[0-9a-z]+)$/.exec(a.uri)?.[1] : undefined;
  const href = a.missing ? null : linkHref(a.uri);
  const isRow = (e: DragEvent) => [...e.dataTransfer.types].includes(ROW);

  const onKey = (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const target = e.key === "ArrowUp" ? previousId : nextId;
    if (target) onMove(a.id, target);
  };

  return (
    <li
      className={`attachment ${a.missing ? "missing" : ""} ${over ? "drop-over" : ""}`}
      draggable={count > 1}
      onDragStart={(e) => {
        e.dataTransfer.setData(ROW, a.id);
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
        const dragged = e.dataTransfer.getData(ROW);
        if (dragged) onMove(dragged, a.id);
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
