import { useEffect, useMemo, useRef, useState } from "react";
import { api, type TaskDetail } from "../../api";
import { useUploads } from "../../hooks/useUploads";
import { attachFiles, attachmentUploads, inOrder, moveId } from "../../task-attachments";
import { Icon } from "../../util";
import { UploadList } from "../UploadList";
import { AssetPreview } from "./attachments/AssetPreview";
import { AttachmentRow } from "./attachments/AttachmentRow";
import { DocPicker } from "./attachments/DocPicker";

interface Props {
  task: TaskDetail;
  onChanged: () => void;
  onError: (message: string) => void;
}

/**
 * The task's attachments (docs/suite/docs.md §7, §8): docs and files with thumbnails for images,
 * opened in Docs' viewers, removed, reordered by dragging; files uploaded (the button here, or a
 * drop anywhere on the drawer) and attached in one step; existing docs attached through a picker.
 * The list is the task's own (`get_task`), so ones agents add show up with the drawer's live refresh.
 */
export function Attachments({ task, onChanged, onError }: Props) {
  const list = task.attachments ?? [];
  const subject = `task://${task.id}`;
  const { uploads, dismiss } = useUploads(attachmentUploads(task.id));
  const [order, setOrder] = useState<string[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const shown = inOrder(list, order);
  const attached = useMemo(() => new Set(list.map((a) => a.uri)), [list]);

  // A fresh read of the task (after a change here or anyone else's) replaces the order shown meanwhile.
  useEffect(() => setOrder(null), [task.attachments]);

  const fail = (e: any) => onError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e));
  const move = async (from: number, to: number) => {
    const ids = moveId(shown.map((a) => a.id), from, to);
    if (ids.every((id, i) => id === shown[i]!.id)) return;
    setOrder(ids);
    try {
      await api.reorderAttachments({ subject, order: ids });
      onChanged();
    } catch (e) {
      setOrder(null);
      fail(e);
    }
  };
  const remove = async (uri: string) => {
    try {
      await api.detach({ subject, target: uri });
      onChanged();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <section className="section attachments">
      <div className="attachments-head">
        <h3>Attachments{list.length ? ` · ${list.length}` : ""}</h3>
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => fileInput.current?.click()} title="Upload files (or drop them on the drawer)">
          <Icon name="up" size={13} /> Upload
        </button>
        <button className="btn ghost small" onClick={() => setPicking(true)} disabled={picking}>
          <Icon name="doc" size={13} /> Attach doc
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            attachFiles(task.id, [...(e.target.files ?? [])], onChanged, onError);
            e.target.value = "";
          }}
        />
      </div>
      {picking && (
        <DocPicker
          attached={attached}
          onClose={() => setPicking(false)}
          onPick={async (hit, note) => {
            await api.attach({ subject, target: hit.stable_uri, note: note || undefined });
            onChanged();
          }}
        />
      )}
      <UploadList uploads={uploads} onDismiss={dismiss} />
      {shown.length > 0 ? (
        <ul className="attachment-list">
          {shown.map((a, i) => (
            <AttachmentRow key={a.id} attachment={a} index={i} count={shown.length} onPreview={setPreview} onRemove={() => remove(a.uri)} onMove={move} />
          ))}
        </ul>
      ) : (
        !uploads.length && <div className="attachments-empty muted small">No attachments. Drop files here, or attach a doc.</div>
      )}
      {preview && <AssetPreview id={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}
