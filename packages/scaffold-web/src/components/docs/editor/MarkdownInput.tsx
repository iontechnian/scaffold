import { useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import type { AssetDTO } from "../../../api";
import { rememberAsset } from "../../../hooks/useAssetEmbeds";
import { namePasted, uploadKey } from "../../../upload-files";
import { assetMarkdown, insertAt, placeholder, replacePlaceholder } from "./markdown-insert";

interface Props {
  value: string;
  /** Takes an updater, since an upload finishing rewrites the text the person may have changed meanwhile. */
  onChange: (update: (text: string) => string) => void;
  upload: (file: File, key: string) => Promise<AssetDTO>;
}

/**
 * The editor's textarea. Pasting or dropping files (a screenshot, a video) uploads them: a placeholder
 * goes in at the cursor at once and becomes `![name](asset://...)` when the upload is done, or goes
 * away if it fails (the upload list says why). "Add a file" above it does the same with a file picker.
 */
export function MarkdownInput({ value, onChange, upload }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const cursor = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    if (cursor.current === null || !ref.current) return;
    ref.current.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [value]);

  function add(files: File[]) {
    const ta = ref.current;
    if (!ta || !files.length) return;
    const [start, end] = [ta.selectionStart, ta.selectionEnd];
    const items = files.map((file) => ({ file, key: uploadKey() }));
    const text = items.map((i) => placeholder(i.key, i.file.name)).join("\n");
    onChange((v) => {
      const r = insertAt(v, start, end, text);
      cursor.current = r.cursor;
      return r.text;
    });
    for (const { file, key } of items) {
      upload(file, key).then(
        (asset) => {
          rememberAsset(asset);
          onChange((v) => replacePlaceholder(v, key, assetMarkdown(file.name, asset.uri, asset.media_type)));
        },
        () => onChange((v) => replacePlaceholder(v, key, "")),
      );
    }
  }

  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    add(files.map((f) => namePasted(f)));
  };
  const onDrop = (e: DragEvent) => {
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    e.preventDefault();
    add(files);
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
              add([...(e.target.files ?? [])]);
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
        const text = e.target.value;
        onChange(() => text);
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
