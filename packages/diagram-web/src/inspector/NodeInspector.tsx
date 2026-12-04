import { LinkList } from "./LinkList.js";
import { Description, InspectorHead, nodeLabel, Ref, type InspectorProps } from "./parts.js";

/** A node: kind, group, description, links, tags, and its arrows to and from other nodes. */
export function NodeInspector({ id, ...p }: InspectorProps & { id: string }) {
  const { doc, env, onSelect } = p;
  const node = doc.nodes.find((n) => n.id === id);
  if (!node) return null;
  const group = node.group ? doc.groups.find((g) => g.id === node.group) : undefined;
  const arrows = doc.edges.filter((e) => e.from === node.id || e.to === node.id);
  const other = (nid: string) => <Ref sel={{ kind: "node", id: nid }} label={nodeLabel(doc, nid)} onSelect={onSelect} />;
  return (
    <>
      <InspectorHead title={node.label} kind={node.kind} id={node.id} onClose={p.onClose} />
      {group && (
        <p className="dg-meta">
          In <Ref sel={{ kind: "group", id: group.id }} label={group.label} onSelect={onSelect} />
        </p>
      )}
      <Description text={node.description} env={env} />
      <LinkList uris={node.links ?? []} env={env} />
      {!!node.tags?.length && (
        <p className="dg-tags">
          {node.tags.map((t, i) => (
            <span key={`${i}:${t}`}>{t}</span>
          ))}
        </p>
      )}
      {arrows.length > 0 && (
        <section className="dg-arrows">
          <h4>Arrows</h4>
          <ul>
            {arrows.map((e) => (
              <li key={e.id}>
                {e.from === node.id ? <>to {other(e.to)}</> : <>from {other(e.from)}</>}
                {(e.label ?? e.kind) && (
                  <>
                    {" "}
                    <Ref sel={{ kind: "edge", id: e.id }} label={(e.label ?? e.kind)!} onSelect={onSelect} muted />
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
