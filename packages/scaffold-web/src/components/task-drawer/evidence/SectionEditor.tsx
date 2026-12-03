import type { ReactNode } from "react";
import { DRAFT_KINDS, type AssetSide, type DraftAsset, type DraftSection, type SectionPatch } from "../../../task-evidence/evidence-draft";
import { Icon } from "../../../util";
import { AssetListEditor } from "./AssetListEditor";

interface Props {
  section: DraftSection;
  first: boolean;
  last: boolean;
  /** Changes this section's own fields; only the fields changed, so the form applies them to its current draft. */
  onChange: (patch: SectionPatch) => void;
  onCaption: (side: AssetSide, index: number, caption: string) => void;
  onRemoveAsset: (side: AssetSide, index: number) => void;
  onFiles: (side: AssetSide, files: File[]) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}

const Field = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => (
  <label className={`evidence-field ${wide ? "wide" : ""}`}>
    <span>{label}</span>
    {children}
  </label>
);

/** One section of the add-evidence form: its kind's fields, an optional title, and move and remove. */
export function SectionEditor({ section: s, first, last, onChange, onCaption, onRemoveAsset, onFiles, onMove, onRemove }: Props) {
  const set = onChange;
  const assets = (side: AssetSide, label: string, list: DraftAsset[]) => (
    <AssetListEditor
      label={label}
      assets={list}
      onFiles={(files) => onFiles(side, files)}
      onCaption={(i, caption) => onCaption(side, i, caption)}
      onRemove={(i) => onRemoveAsset(side, i)}
    />
  );
  return (
    <fieldset className="evidence-section-editor">
      <div className="evidence-section-editor-head">
        <b>{DRAFT_KINDS.find((k) => k.kind === s.kind)?.label}</b>
        <input className="evidence-section-title" value={s.title} placeholder="Heading (optional)" aria-label="Section heading" maxLength={200} onChange={(e) => set({ title: e.target.value })} />
        <button type="button" className="icon-btn" title="Move up" disabled={first} onClick={() => onMove(-1)}>
          <Icon name="up" size={14} />
        </button>
        <button type="button" className="icon-btn" title="Move down" disabled={last} onClick={() => onMove(1)}>
          <Icon name="down" size={14} />
        </button>
        <button type="button" className="icon-btn" title="Remove section" onClick={onRemove}>
          <Icon name="trash" size={14} />
        </button>
      </div>
      {s.kind === "before_after" && (
        <div className="evidence-sides">
          {assets("before", "Before", s.before)}
          {assets("after", "After", s.after)}
        </div>
      )}
      {s.kind === "images" && assets("images", "Images", s.images)}
      {(s.kind === "before_after" || s.kind === "images") && (
        <Field label="Caption" wide>
          <input value={s.caption} maxLength={1000} placeholder="What the section shows, in a sentence" onChange={(e) => set({ caption: e.target.value })} />
        </Field>
      )}
      {s.kind === "test_run" && (
        <div className="evidence-fields">
          <Field label="Command" wide>
            <input value={s.command} placeholder="npm test" onChange={(e) => set({ command: e.target.value })} />
          </Field>
          <Field label="Result">
            <select value={s.passed ? "passed" : "failed"} onChange={(e) => set({ passed: e.target.value === "passed" })}>
              <option value="passed">Passed</option>
              <option value="failed">Failed</option>
            </select>
          </Field>
          <Field label="Exit code">
            <input value={s.exit_code} inputMode="numeric" placeholder="0" onChange={(e) => set({ exit_code: e.target.value })} />
          </Field>
          <Field label="Summary" wide>
            <input value={s.summary} maxLength={500} placeholder="142 passed, 0 failed" onChange={(e) => set({ summary: e.target.value })} />
          </Field>
          <Field label="Output (optional)" wide>
            <textarea rows={4} className="mono" value={s.output} onChange={(e) => set({ output: e.target.value })} />
          </Field>
        </div>
      )}
      {s.kind === "note" && (
        <Field label="Note (markdown)" wide>
          <textarea rows={4} value={s.markdown} placeholder="What was checked and how" onChange={(e) => set({ markdown: e.target.value })} />
        </Field>
      )}
      {s.kind === "link" && (
        <div className="evidence-fields">
          <Field label="Link" wide>
            <input value={s.url} placeholder="https://github.com/…/pull/12, task://WEB-12, doc://arch/overview" onChange={(e) => set({ url: e.target.value })} />
          </Field>
          <Field label="Label (optional)" wide>
            <input value={s.label} maxLength={200} onChange={(e) => set({ label: e.target.value })} />
          </Field>
        </div>
      )}
    </fieldset>
  );
}
