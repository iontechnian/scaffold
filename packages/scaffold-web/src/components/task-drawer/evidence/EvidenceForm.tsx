import { useState } from "react";
import { api, type EvidenceDTO } from "../../../api";
import { useUploads } from "../../../hooks/useUploads";
import * as d from "../../../task-evidence/evidence-draft";
import { UploadList } from "../../UploadList";
import { SectionEditor } from "./SectionEditor";

interface Props {
  taskRef: string;
  onAdded: (record: EvidenceDTO) => void;
  onCancel: () => void;
}

/**
 * The form a person adds evidence with (docs/suite/evidence.md §6): a title and summary, then
 * sections in order. Images upload through the same one-time URL flow as everywhere else in the app
 * (decisions.md D42) and join their section once the PUT returns the ready asset, so a record added
 * from the web never holds a pending upload. Adding waits for running uploads. Every change is a
 * functional update applied to the draft as it is then, so an upload landing mid-edit is never lost.
 */
export function EvidenceForm({ taskRef, onAdded, onCancel }: Props) {
  const [draft, setDraft] = useState<d.EvidenceDraft>(d.emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { uploads, busy, upload, dismiss } = useUploads();

  const addFiles = (key: string, side: d.AssetSide, files: File[]) => {
    const { accepted, refused } = d.mediaFiles(files);
    setError(refused.length ? `Only images and videos go in this section; not added: ${refused.join(", ")}. Put a log in a test run's output, or link it.` : null);
    for (const file of accepted)
      upload(file).then(
        (asset) => setDraft((cur) => d.updateAssets(cur, key, side, (list) => [...list, d.draftAsset(asset)])),
        () => undefined, // shown in the upload list
      );
  };

  const submit = async () => {
    const out = d.toAddInput(draft);
    if ("problem" in out) return setError(out.problem);
    setSaving(true);
    setError(null);
    try {
      onAdded(await api.addEvidence(taskRef, out.input));
    } catch (e: any) {
      setError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e));
      setSaving(false);
    }
  };

  return (
    <form
      className="evidence-form"
      aria-label="Add evidence"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      // Esc in a field keeps the drawer (and the draft) open.
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
    >
      <input
        className="evidence-form-title"
        autoFocus
        value={draft.title}
        maxLength={200}
        placeholder='What this proves, e.g. "Login form validation"'
        aria-label="Title"
        onChange={(e) => {
          const title = e.target.value;
          setDraft((cur) => ({ ...cur, title }));
        }}
      />
      <textarea
        rows={2}
        value={draft.summary}
        maxLength={2000}
        placeholder="Summary (optional): what was shown, in a sentence or two"
        aria-label="Summary"
        onChange={(e) => {
          const summary = e.target.value;
          setDraft((cur) => ({ ...cur, summary }));
        }}
      />
      {draft.sections.map((s, i) => (
        <SectionEditor
          key={s.key}
          section={s}
          first={i === 0}
          last={i === draft.sections.length - 1}
          onChange={(patch) => setDraft((cur) => d.patchSection(cur, s.key, patch))}
          onCaption={(side, i, caption) => setDraft((cur) => d.setCaption(cur, s.key, side, i, caption))}
          onRemoveAsset={(side, i) => setDraft((cur) => d.removeAsset(cur, s.key, side, i))}
          onFiles={(side, files) => addFiles(s.key, side, files)}
          onMove={(by) => setDraft((cur) => d.moveSection(cur, s.key, by))}
          onRemove={() => setDraft((cur) => d.removeSection(cur, s.key))}
        />
      ))}
      <div className="evidence-add-section">
        <span className="muted small">Add a section:</span>
        {d.DRAFT_KINDS.map((k) => (
          <button key={k.kind} type="button" className="btn small" onClick={() => setDraft((cur) => ({ ...cur, sections: [...cur.sections, d.emptySection(k.kind)] }))}>
            + {k.label}
          </button>
        ))}
      </div>
      <UploadList uploads={uploads} onDismiss={dismiss} />
      {error && <div className="banner error">{error}</div>}
      <div className="row-end">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={saving || busy} title={busy ? "Waiting for uploads to finish" : undefined}>
          {busy ? "Uploading…" : "Add evidence"}
        </button>
      </div>
    </form>
  );
}
