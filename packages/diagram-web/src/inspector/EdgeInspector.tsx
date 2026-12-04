import { LinkList } from "./LinkList.js";
import { Description, InspectorHead, nodeLabel, Ref, type InspectorProps } from "./parts.js";

/** An arrow: its two nodes, description and links. Untitled arrows are named "From -> To", as their links are (D51). */
export function EdgeInspector({ id, ...p }: InspectorProps & { id: string }) {
  const { doc, env, onSelect } = p;
  const edge = doc.edges.find((e) => e.id === id);
  if (!edge) return null;
  const from = nodeLabel(doc, edge.from);
  const to = nodeLabel(doc, edge.to);
  return (
    <>
      <InspectorHead title={edge.label ?? `${from} -> ${to}`} kind={edge.kind} id={edge.id} onClose={p.onClose} />
      <p className="dg-meta">
        <Ref sel={{ kind: "node", id: edge.from }} label={from} onSelect={onSelect} /> {edge.bidirectional ? "<->" : "->"}{" "}
        <Ref sel={{ kind: "node", id: edge.to }} label={to} onSelect={onSelect} />
      </p>
      <Description text={edge.description} env={env} />
      <LinkList uris={edge.links ?? []} env={env} />
    </>
  );
}
