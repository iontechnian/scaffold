/**
 * How the page's markdown is edited: `live` renders it in place, raw syntax only on the cursor's
 * line (Obsidian's Live Preview); `source` is the plain markdown; `reading` shows the page as it
 * reads, not editable (DOCS-16).
 */
export type EditorMode = "live" | "source" | "reading";

export const EDITOR_MODES: { mode: EditorMode; label: string; title: string }[] = [
  { mode: "live", label: "Live", title: "Live preview: formatting shows as you type; the markdown shows on the line you're on" },
  { mode: "source", label: "Source", title: "The plain markdown" },
  { mode: "reading", label: "Reading", title: "The page as it reads" },
];

/** What MarkdownInput asks of the loaded editor: files from the picker go in place of its selection. */
export interface EditorHandle {
  addFiles(files: File[]): void;
}
