import { EditorView, WidgetType } from "@codemirror/view";
import { createRoot, type Root } from "react-dom/client";
import { Markdown } from "../../../../util";

const roots = new WeakMap<HTMLElement, Root>();

/**
 * A piece of the page drawn by the app's own renderer (`Markdown`): an image, an `asset://` embed,
 * a `doc://` diagram, a table. So the live preview shows exactly what reading the page shows, with
 * useAssetEmbeds' signed URLs and useDocEmbeds' diagrams, and nothing is rendered twice. Equal
 * source, equal widget: CodeMirror keeps the drawn one while the text around it changes. A click on
 * it (not on a link or a control inside it) puts the cursor there, which shows its markdown.
 */
export class MarkdownWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly block: boolean,
  ) {
    super();
  }

  eq(other: MarkdownWidget) {
    return other.source === this.source && other.block === this.block;
  }

  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = `cm-md-widget ${this.block ? "cm-md-widget-block" : "cm-md-widget-inline"}`;
    const root = createRoot(el);
    roots.set(el, root);
    root.render(<Markdown text={this.source} className="cm-md-rendered" />);
    el.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || (e.target as Element).closest("a, button, input, video, .react-flow, .task-block-row")) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: view.posAtDOM(el) } });
      view.focus();
    });
    return el;
  }

  destroy(el: HTMLElement) {
    const root = roots.get(el);
    // Not while React may be rendering (a widget can go during another root's commit).
    if (root) setTimeout(() => root.unmount());
  }

  get estimatedHeight() {
    return this.block ? 48 : -1;
  }

  ignoreEvent() {
    return true;
  }
}
