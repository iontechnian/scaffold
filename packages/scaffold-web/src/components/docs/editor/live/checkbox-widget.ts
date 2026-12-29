import { EditorView, WidgetType } from "@codemirror/view";

/** The change that ticks or unticks the task marker `[ ]`/`[x]` starting at `from`. */
export const toggleTask = (from: number, checked: boolean) => ({ from: from + 1, to: from + 2, insert: checked ? " " : "x" });

/**
 * A task's `[ ]` or `[x]` as a checkbox. Clicking it edits the text (`[ ]` <-> `[x]`), an ordinary
 * change that undo takes back; the cursor stays where it was.
 */
export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: this.checked, className: "cm-md-task" });
    box.setAttribute("aria-label", this.checked ? "Done task" : "Open task");
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => {
      e.preventDefault();
      view.dispatch({ changes: toggleTask(view.posAtDOM(box), this.checked) });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}
