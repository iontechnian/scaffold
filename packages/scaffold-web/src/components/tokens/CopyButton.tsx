import { useState } from "react";
import { Icon } from "../../util";

/** Copies `text` to the clipboard and says so for a moment. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false); // no clipboard access (e.g. plain http): the text is selectable instead
    }
    setTimeout(() => setCopied(null), 1600);
  };
  return (
    <button type="button" className="btn small" onClick={copy}>
      <Icon name={copied ? "check" : "doc"} size={13} /> {copied === null ? label : copied ? "Copied" : "Select and copy it"}
    </button>
  );
}
