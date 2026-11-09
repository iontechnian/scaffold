import { useState } from "react";
import type { CommentKind } from "../../api";

const COMMENT_KINDS: CommentKind[] = ["comment", "progress", "question", "decision", "result"];

export function CommentComposer({ onPost }: { onPost: (body: string, kind: CommentKind) => Promise<void> }) {
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<CommentKind>("comment");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await onPost(body.trim(), kind);
      setBody("");
      setKind("comment");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="composer">
      <textarea
        rows={3}
        placeholder="Write a comment… (markdown, Ctrl+Enter to send)"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && submit()}
      />
      <div className="row-end">
        <select value={kind} onChange={(e) => setKind(e.target.value as CommentKind)}>
          {COMMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <button className="btn primary" disabled={busy || !body.trim()} onClick={submit}>
          Comment
        </button>
      </div>
    </div>
  );
}
