import { useRef, useState, type DragEvent } from "react";

/** Whether a drag carries files (not text or links dragged from the page, nor rows dragged to reorder). */
export function draggedFiles(dt: DataTransfer | null): boolean {
  return !!dt && [...dt.types].includes("Files");
}

/**
 * Makes an element a drop zone for files (not text, links or the attachment rows dragged to reorder):
 * spread `handlers` on it and show a hint while `dragging`. The enter/leave count keeps `dragging`
 * steady while the drag crosses the element's children.
 */
export function useFileDrop(onFiles: (files: File[]) => void, enabled = true) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const handlers = {
    onDragEnter: (e: DragEvent) => {
      if (!enabled || !draggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      depth.current++;
      setDragging(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!enabled || !draggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: DragEvent) => {
      if (!enabled || !draggedFiles(e.dataTransfer)) return;
      if (--depth.current <= 0) (depth.current = 0), setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      if (!enabled || !draggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = [...e.dataTransfer.files];
      if (files.length) onFiles(files);
    },
  };
  return { dragging, handlers };
}
