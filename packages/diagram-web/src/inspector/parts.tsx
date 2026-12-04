import type { DiagramDocument } from "@scaffold/diagram-core";
import type { DiagramEnv } from "../env.js";
import type { DiagramSelection } from "../selection.js";

/** What every inspector gets: the diagram, the app's environment, and a way to select something else. */
export interface InspectorProps {
  doc: DiagramDocument;
  env: DiagramEnv;
  onSelect: (sel: DiagramSelection) => void;
  onClose: () => void;
}

/** The inspector's heading: title, kind badge and id (what `#node=` links name), and a close button. */
export function InspectorHead({ title, kind, id, onClose }: { title: string; kind: string | undefined; id: string; onClose: () => void }) {
  return (
    <header className="dg-inspector-head">
      <div>
        <h3>{title}</h3>
        <div className="dg-meta">
          {kind && <span className="dg-kind">{kind}</span>} <code>{id}</code>
        </div>
      </div>
      <button className="dg-close" onClick={onClose} aria-label="Close the inspector" title="Close">
        ×
      </button>
    </header>
  );
}

/** A description, rendered as markdown by the app. */
export function Description({ text, env }: { text: string | undefined; env: DiagramEnv }) {
  return text ? <div className="dg-description">{env.renderMarkdown(text)}</div> : <p className="dg-empty">No description.</p>;
}

/** A button naming another node (or group) of the diagram that selects it. */
export function Ref({ sel, label, onSelect, muted }: { sel: DiagramSelection; label: string; onSelect: InspectorProps["onSelect"]; muted?: boolean }) {
  return (
    <button className={muted ? "dg-ref muted" : "dg-ref"} onClick={() => onSelect(sel)}>
      {label}
    </button>
  );
}

/** A node's label by id, or the id when the node is gone. */
export const nodeLabel = (doc: DiagramDocument, id: string) => doc.nodes.find((n) => n.id === id)?.label ?? id;
