import { Description, InspectorHead, Ref, type InspectorProps } from "./parts.js";

/** A group: its description, the group it sits in, and what it holds. */
export function GroupInspector({ id, ...p }: InspectorProps & { id: string }) {
  const { doc, env, onSelect } = p;
  const group = doc.groups.find((g) => g.id === id);
  if (!group) return null;
  const parent = group.parent ? doc.groups.find((g) => g.id === group.parent) : undefined;
  const members = [
    ...doc.groups.filter((g) => g.parent === group.id).map((g) => ({ sel: { kind: "group" as const, id: g.id }, label: g.label })),
    ...doc.nodes.filter((n) => n.group === group.id).map((n) => ({ sel: { kind: "node" as const, id: n.id }, label: n.label })),
  ];
  return (
    <>
      <InspectorHead title={group.label} kind="group" id={group.id} onClose={p.onClose} />
      {parent && (
        <p className="dg-meta">
          In <Ref sel={{ kind: "group", id: parent.id }} label={parent.label} onSelect={onSelect} />
        </p>
      )}
      <Description text={group.description} env={env} />
      {members.length > 0 && (
        <p className="dg-meta">
          Holds{" "}
          {members.map((m, i) => (
            <span key={m.sel.id}>
              {i ? ", " : ""}
              <Ref sel={m.sel} label={m.label} onSelect={onSelect} />
            </span>
          ))}
        </p>
      )}
    </>
  );
}
