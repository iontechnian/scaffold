import { EditorView } from "@codemirror/view";
import { namePasted } from "../../../../upload-files";

/** Adds files to the page in place of `from..to` (see DraftSession.addFiles). */
export type AddFiles = (files: File[], from: number, to: number) => void;

/**
 * Pasted and dropped files: a paste goes in place of the selection (a pasted screenshot named
 * by `namePasted`), a drop where it lands. Text pastes and drops stay CodeMirror's.
 */
export const fileInput = (add: AddFiles) =>
  EditorView.domEventHandlers({
    paste(e, view) {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return false;
      e.preventDefault();
      const { from, to } = view.state.selection.main;
      add(files.map((f) => namePasted(f)), from, to);
      return true;
    },
    dragover(e, view) {
      if (!e.dataTransfer?.types.includes("Files")) return false;
      e.preventDefault();
      view.dom.classList.add("dragging");
      return true;
    },
    dragleave(_e, view) {
      view.dom.classList.remove("dragging");
      return false;
    },
    drop(e, view) {
      view.dom.classList.remove("dragging");
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return false;
      e.preventDefault();
      const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
      add(files, at, at);
      return true;
    },
  });
