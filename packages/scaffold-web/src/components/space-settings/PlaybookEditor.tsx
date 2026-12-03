import { useEffect, useState } from "react";
import { api, type PlaybookDTO } from "../../api";
import { draftFrom, followStored, isDirty, isStale } from "../../playbook-draft";
import { timeAgo } from "../../util";
import { PlaybookHistory } from "./PlaybookHistory";

const SOURCE: Record<PlaybookDTO["source"], string> = {
  space: "Set for this space",
  instance: "Inherited from the instance-wide playbook",
  builtin: "Built-in default",
};

interface Props {
  spaceKey: string;
  playbook: PlaybookDTO;
  /** Counts changes made here, so the history reloads after each one. */
  changes: number;
  busy: boolean;
  change: (fn: () => Promise<PlaybookDTO>) => Promise<boolean>;
  onError: (e: unknown) => void;
}

/** One playbook: where its text comes from, a textarea to override it for this space, reset, and its history. */
export function PlaybookEditor({ spaceKey, playbook, changes, busy, change, onError }: Props) {
  const [draft, setDraft] = useState(() => draftFrom(playbook.body));
  const [showHistory, setShowHistory] = useState(false);
  const text = draft.text;
  const dirty = isDirty(draft, playbook.body);

  // A new stored text (a save, reset or restore, here or by someone else, or a live refresh) replaces
  // the text being edited only when there is no draft; a draft is kept, with a notice below.
  useEffect(() => setDraft((d) => followStored(d, playbook.body)), [playbook.body]);

  const setText = (t: string) => setDraft((d) => ({ ...d, text: t }));
  const discard = () => setDraft(draftFrom(playbook.body));

  return (
    <div className="playbook">
      <div className="playbook-head">
        <strong>{playbook.title}</strong>
        <span className={`playbook-source ${playbook.source}`}>{SOURCE[playbook.source]}</span>
      </div>
      <p className="settings-help small">
        {playbook.description}
        {playbook.updated_by && playbook.updated_at ? ` Last changed by ${playbook.updated_by} ${timeAgo(playbook.updated_at)}.` : ""}
      </p>
      <textarea className="playbook-text" aria-label={`${playbook.title} for ${spaceKey}`} value={text} rows={Math.min(16, Math.max(6, text.split("\n").length + 1))} disabled={busy} onChange={(e) => setText(e.target.value)} />
      {isStale(draft, playbook.body) && (
        <p className="playbook-stale small" role="status">
          The stored text changed while you were editing. Saving replaces it with yours; discard your changes to see the new text.
        </p>
      )}
      <div className="playbook-actions">
        <button className="btn primary small" disabled={busy || !dirty || !text.trim()} onClick={() => change(() => api.setPlaybook(playbook.name, spaceKey, text))}>
          Save for {spaceKey}
        </button>
        {dirty && (
          <button className="btn small" disabled={busy} onClick={discard}>
            Discard changes
          </button>
        )}
        {playbook.source === "space" && (
          <button className="btn small" disabled={busy} onClick={() => change(() => api.resetPlaybook(playbook.name, spaceKey))}>
            Reset to default
          </button>
        )}
        <button className="btn ghost small" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
          {showHistory ? "Hide history" : "History"}
        </button>
      </div>
      {showHistory && (
        <PlaybookHistory
          spaceKey={spaceKey}
          playbook={playbook}
          changes={changes}
          busy={busy}
          onRestore={(body) => change(() => api.setPlaybook(playbook.name, spaceKey, body))}
          onReset={() => change(() => api.resetPlaybook(playbook.name, spaceKey))}
          onError={onError}
        />
      )}
    </div>
  );
}
