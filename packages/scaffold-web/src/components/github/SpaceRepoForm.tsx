import { useState } from "react";
import { Icon } from "../../util";

interface Props {
  /** The repo it replaces, prefilled; absent when the space has none yet. */
  current?: string | null;
  busy: boolean;
  /** Sets the repo; true when GitHub confirmed it, so the form closes or clears. */
  onSave: (repo: string) => Promise<boolean>;
  /** Shown when changing an existing repo: goes back without saving. */
  onCancel?: () => void;
}

/** The `owner/name` field of Space settings' GitHub section (GH-11): admins set or change the space's repo. */
export function SpaceRepoForm({ current, busy, onSave, onCancel }: Props) {
  const [repo, setRepo] = useState(current ?? "");
  const wanted = repo.trim();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await onSave(wanted)) setRepo("");
  };
  return (
    <form className="token-form space-repo-form" onSubmit={submit}>
      <label className="field">
        <span>Repository</span>
        <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label="GitHub repository" autoFocus={!!onCancel} />
      </label>
      <div className="token-form-actions">
        <button className="btn primary" disabled={busy || !wanted || wanted === current}>
          <Icon name="link" size={14} /> {busy ? "Checking with GitHub…" : current ? "Change" : "Set repository"}
        </button>
        {onCancel && (
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
