import { groupAndDescendants } from "../../editor/geometry.js";
import { InspectorHead, Ref } from "../parts.js";
import { DescriptionField, SelectField, TextField } from "./fields.js";
import { groupOptions, orNull, type FormProps } from "./form-props.js";

/** A group while editing: label, the group it sits in, description, and what it holds. */
export function GroupForm({ doc, env, id, edit, onSelect, onClose }: FormProps) {
  const group = doc.groups.find((g) => g.id === id);
  if (!group) return null;
  const update = (fields: Record<string, unknown>) => edit([{ op: "update_group", id, ...fields }]);
  const members = [
    ...doc.groups.filter((g) => g.parent === id).map((g) => ({ sel: { kind: "group" as const, id: g.id }, label: g.label })),
    ...doc.nodes.filter((n) => n.group === id).map((n) => ({ sel: { kind: "node" as const, id: n.id }, label: n.label })),
  ];
  return (
    <>
      <InspectorHead title={group.label} kind="group" id={group.id} onClose={onClose} />
      <TextField label="Label" value={group.label} required onSave={(label) => update({ label })} />
      <SelectField label="Inside" value={group.parent ?? ""} options={groupOptions(doc, groupAndDescendants(doc, id))} onSave={(p) => update({ parent: p || null })} />
      <DescriptionField value={group.description ?? ""} render={env.renderMarkdown} onSave={(v) => update({ description: orNull(v) })} />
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
      <p className="dg-empty">Deleting a group keeps what is in it.</p>
    </>
  );
}
