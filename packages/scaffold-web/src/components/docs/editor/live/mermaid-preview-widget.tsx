import { WidgetType } from "@codemirror/view";
import { createRoot, type Root } from "react-dom/client";
import { EmbedBoundary } from "../../EmbedBoundary";
import { MermaidDiagram } from "../../MermaidDiagram";

const roots = new WeakMap<HTMLElement, Root>();

function draw(root: Root, source: string) {
  root.render(
    <EmbedBoundary uri="" caption="" fallback={<div className="mermaid-error">Couldn't load Mermaid to draw this diagram.</div>}>
      <MermaidDiagram source={source} variant="preview" />
    </EmbedBoundary>,
  );
}

/**
 * The live diagram under a mermaid block being edited (or Mermaid's message on it). It updates in
 * place as the source changes, so the diagram keeps its last drawing while the new one is debounced.
 */
export class MermaidPreviewWidget extends WidgetType {
  constructor(readonly source: string) {
    super();
  }

  eq(other: MermaidPreviewWidget) {
    return other.source === this.source;
  }

  toDOM() {
    const el = document.createElement("div");
    el.className = "cm-mermaid-preview";
    const root = createRoot(el);
    roots.set(el, root);
    draw(root, this.source);
    return el;
  }

  updateDOM(el: HTMLElement) {
    const root = roots.get(el);
    if (!root) return false;
    draw(root, this.source);
    return true;
  }

  destroy(el: HTMLElement) {
    const root = roots.get(el);
    if (root) setTimeout(() => root.unmount());
  }

  get estimatedHeight() {
    return 120;
  }

  ignoreEvent() {
    return true;
  }
}
