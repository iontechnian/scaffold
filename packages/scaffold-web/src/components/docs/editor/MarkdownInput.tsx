import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent } from "react";
import { AuthRequired } from "../../../api";
import { rememberAsset } from "../../../hooks/useAssetEmbeds";
import { namePasted } from "../../../upload-files";
import type { DraftSession } from "./drafts";

interface Props {
  /** The draft being edited: its content is this textarea's value, and files added here upload through it. */
  session: DraftSession;
  /** An upload's request found the sign-in expired. */
  onAuthRequired: () => void;
}

/**
 * The editor's textarea. Pasting or dropping files (a screenshot, a video) uploads them: a placeholder
 * goes in at the cursor at once (in place of the selection when pasting) and becomes
 * `![name](asset://...)` when the upload is done, or goes away if it fails (the upload list says why).
 * "Add a file" above it does the same with a file picker. The uploads belong to the draft
 * (DraftSession.addFiles), so they finish into it even if the editor is left meanwhile.
 */
export function MarkdownInput({ session, onAuthRequired }: Props) {
  const value = useSyncExternalStore(session.subscribe, () => session.draft.content);
  const ref = useRef<HTMLTextAreaElement>(null);
  const cursor = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    if (cursor.current === null || !ref.current) return;
    ref.current.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [value]);

  /** Adds files at the caret: in place of the selection, or (a drop) just before it. */
  function add(files: File[], replaceSelection: boolean) {
    const ta = ref.current;
    if (!ta || !files.length) return;
    const start = ta.selectionStart;
    const r = session.addFiles(files, start, replaceSelection ? ta.selectionEnd : start);
    cursor.current = r.cursor;
    for (const sent of r.uploads) sent.then(rememberAsset, (e) => e instanceof AuthRequired && onAuthRequired());
  }

  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    add(files.map((f) => namePasted(f)), true);
  };
  const onDrop = (e: DragEvent) => {
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    e.preventDefault();
    add(files, false);
  };
  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setDragging(true);
  };

  return (
    <>
      <div className="doc-editor-hint muted small">
        Markdown. Paste or drop a screenshot, or{" "}
        <label className="link small">
          add a file
          <input
            type="file"
            multiple
            hidden
            onChange={(e) => {
              add([...(e.target.files ?? [])], true);
              e.target.value = "";
            }}
          />
        </label>
        .
      </div>
      <textarea
        ref={ref}
        className={`doc-editor-input${dragging ? " dragging" : ""}`}
        value={value}
        onChange={(e) => {
          const content = e.target.value;
          session.update((d) => ({ ...d, content }));
        }}
        onPaste={onPaste}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={() => setDragging(false)}
        spellCheck
        aria-label="Page content (markdown)"
        placeholder="Write the page here."
      />
    </>
  );
}
