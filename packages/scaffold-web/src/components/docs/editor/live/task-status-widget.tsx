import { WidgetType } from "@codemirror/view";
import { createRoot, type Root } from "react-dom/client";
import { TaskBlockStatus } from "../../TaskBlockStatus";

const roots = new WeakMap<HTMLElement, Root>();

/** The one line under a tasks block being edited (`TaskBlockStatus`); equal source, equal widget, so typing elsewhere keeps it. */
export class TaskStatusWidget extends WidgetType {
  constructor(readonly source: string) {
    super();
  }

  eq(other: TaskStatusWidget) {
    return other.source === this.source;
  }

  toDOM() {
    const el = document.createElement("div");
    el.className = "cm-task-block-status";
    const root = createRoot(el);
    roots.set(el, root);
    root.render(<TaskBlockStatus source={this.source} />);
    return el;
  }

  updateDOM(el: HTMLElement) {
    const root = roots.get(el);
    if (!root) return false;
    root.render(<TaskBlockStatus source={this.source} />);
    return true;
  }

  destroy(el: HTMLElement) {
    const root = roots.get(el);
    if (root) setTimeout(() => root.unmount());
  }

  ignoreEvent() {
    return true;
  }
}
