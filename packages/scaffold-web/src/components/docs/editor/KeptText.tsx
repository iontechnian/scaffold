import { useState } from "react";

interface Props {
  title: string;
  content: string;
  onDismiss: () => void;
}

/** The person's own text from before they loaded someone else's version, to copy back in. */
export function KeptText({ title, content, onDismiss }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(content).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <section className="kept-text">
      <header>
        <strong>Your text</strong>
        <span className="muted small">not saved{title ? `, titled "${title}"` : ""}: copy what you need into the page</span>
        <span className="spacer" />
        <button className="btn small" onClick={copy}>
          {copied ? "Copied" : "Copy all"}
        </button>
        <button className="btn ghost small" onClick={onDismiss}>
          Done
        </button>
      </header>
      <textarea readOnly value={content} aria-label="Your unsaved text" onFocus={(e) => e.currentTarget.select()} />
    </section>
  );
}
