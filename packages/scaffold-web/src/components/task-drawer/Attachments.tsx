import { useMemo, useRef, useState } from "react";
import { api, type TaskDetail } from "../../api";
import { useAttachmentOrder } from "../../hooks/useAttachmentOrder";
import { useUploads } from "../../hooks/useUploads";
import { attachFiles, attachmentUploads } from "../../task-attachments/attachment-uploads";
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
  const list = useMemo(() => task.attachments ?? [], [task.attachments]);
  const subject = `task://${task.id}`;
  const { uploads, dismiss } = useUploads(attachmentUploads(task.id));
  const { shown, move: reorder } = useAttachmentOrder(subject, list);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attached = useMemo(() => new Set(list.map((a) => a.uri)), [list]);

  const fail = (e: any) => onError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e));
  const move = async (id: string, target: string) => {
    try {
      if ((await reorder(id, target)) === "saved") onChanged();
    } catch (e) {
      fail(e);
      onChanged();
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
            void attachFiles(task.id, [...(e.target.files ?? [])], onChanged);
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
            <AttachmentRow
              key={a.id}
              attachment={a}
              previousId={shown[i - 1]?.id}
              nextId={shown[i + 1]?.id}
              count={shown.length}
              onPreview={setPreview}
              onRemove={() => remove(a.uri)}
              onMove={move}
            />
          ))}
        </ul>
      ) : (
        !uploads.length && <div className="attachments-empty muted small">No attachments. Drop files here, or attach a doc.</div>
      )}
      {preview && <AssetPreview id={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}
