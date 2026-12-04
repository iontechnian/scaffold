import { InspectorHead } from "../parts.js";
import { DescriptionField, KindField, NODE_KINDS, SelectField, TextField } from "./fields.js";
import { groupOptions, orNull, type FormProps } from "./form-props.js";
import { LinkEditor } from "./LinkEditor.js";
import { ArrowList } from "./ArrowList.js";

/** A node while editing: label, kind, group, description, links, and its arrows to select. */
export function NodeForm({ doc, env, id, edit, onSelect, onClose }: FormProps) {
  const node = doc.nodes.find((n) => n.id === id);
  if (!node) return null;
  const update = (fields: Record<string, unknown>) => edit([{ op: "update_node", id, ...fields }]);
  return (
    <>
      <InspectorHead title={node.label} kind={node.kind} id={node.id} onClose={onClose} />
      <TextField label="Label" value={node.label} required onSave={(label) => update({ label })} />
      <KindField value={node.kind ?? ""} kinds={NODE_KINDS} onSave={(v) => update({ kind: orNull(v) })} />
      <SelectField label="Group" value={node.group ?? ""} options={groupOptions(doc)} onSave={(g) => update({ group: g || null })} />
      <DescriptionField value={node.description ?? ""} render={env.renderMarkdown} onSave={(v) => update({ description: orNull(v) })} />
      <LinkEditor uris={node.links ?? []} env={env} onSave={(links) => update({ links })} />
      <ArrowList doc={doc} nodeId={id} onSelect={onSelect} />
    </>
  );
}
