import { useState } from "react";

interface Props {
  /** The space's repo, `owner/name`, which a bare number refers to. */
  repo: string;
  /** Links what was typed; rejects with the server's refusal, which the form leaves to the caller to show. */
  onLink: (pullRequest: string) => Promise<void>;
  onCancel: () => void;
}

/** The drawer's "Link PR" field (GH-12): a PR number in the space's repo, `owner/repo#42` or its GitHub URL. */
export function LinkPullRequestForm({ repo, onLink, onCancel }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onLink(text);
      setText("");
    } catch {
      // The caller shows the refusal; the text stays for a correction.
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="pr-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        className="inline-input"
        autoFocus
        value={text}
        placeholder={`#42 in ${repo}, or a pull request URL`}
        aria-label="Pull request to link"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
        readOnly={busy}
      />
      <button className="btn primary small" type="submit" disabled={!text.trim() || busy}>
        {busy ? "Linking…" : "Link"}
      </button>
      <button className="btn ghost small" type="button" onClick={onCancel} disabled={busy}>
        Cancel
      </button>
    </form>
  );
}
