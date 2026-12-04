import { insertWaypoint } from "../../edges/waypoint-path.js";
import { centre, nodeBox } from "../../editor/geometry.js";
import { InspectorHead, nodeLabel, Ref } from "../parts.js";
import { CheckField, DescriptionField, EDGE_KINDS, KindField, TextField } from "./fields.js";
import { orNull, type FormProps } from "./form-props.js";
import { LinkEditor } from "./LinkEditor.js";

/**
 * An arrow while editing: label, kind, both ways, description, links; its direction can be swapped,
 * and bends added or removed (Q8, D56: waypoints the person places, dragged on the canvas).
 */
export function EdgeForm({ doc, env, id, edit, onSelect, onClose }: FormProps) {
  const e = doc.edges.find((x) => x.id === id);
  if (!e) return null;
  const update = (fields: Record<string, unknown>) => edit([{ op: "update_edge", id, ...fields }]);
  const from = nodeLabel(doc, e.from);
  const to = nodeLabel(doc, e.to);
  const points = doc.layout.edges[id]?.points ?? [];
  const a = nodeBox(doc, e.from);
  const b = nodeBox(doc, e.to);
  return (
    <>
      <InspectorHead title={e.label ?? `${from} -> ${to}`} kind={e.kind} id={e.id} onClose={onClose} />
      <p className="dg-meta">
        <Ref sel={{ kind: "node", id: e.from }} label={from} onSelect={onSelect} /> {e.bidirectional ? "<->" : "->"} <Ref sel={{ kind: "node", id: e.to }} label={to} onSelect={onSelect} />
        <button className="dg-ref muted" onClick={() => update({ from: e.to, to: e.from })} title="Make the arrow point the other way">
          swap
        </button>
      </p>
      <TextField label="Label" value={e.label ?? ""} placeholder="HTTP /api, writes, publishes order.created" onSave={(v) => update({ label: orNull(v) })} />
      <KindField value={e.kind ?? ""} kinds={EDGE_KINDS} onSave={(v) => update({ kind: orNull(v) })} />
      <CheckField label="Both ways" checked={!!e.bidirectional} onSave={(v) => update({ bidirectional: v || null })} />
      <div className="dg-bends">
        <span>{points.length ? `${points.length} bend${points.length > 1 ? "s" : ""}` : "Routed automatically"}</span>
        {a && b && (
          <button className="dg-ref" onClick={() => edit([{ op: "move", id, points: insertWaypoint([centre(a), centre(b)], points) }])}>
            Add a bend
          </button>
        )}
        {points.length > 0 && (
          <button className="dg-ref" onClick={() => edit([{ op: "move", id, points: null }])}>
            Straighten
          </button>
        )}
      </div>
      <DescriptionField value={e.description ?? ""} render={env.renderMarkdown} onSave={(v) => update({ description: orNull(v) })} />
      <LinkEditor uris={e.links ?? []} env={env} onSave={(links) => update({ links })} />
    </>
  );
}
