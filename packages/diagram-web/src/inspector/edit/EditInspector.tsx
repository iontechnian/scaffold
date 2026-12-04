import type { DiagramSelection } from "../../selection.js";
import { EdgeForm } from "./EdgeForm.js";
import type { FormProps } from "./form-props.js";
import { GroupForm } from "./GroupForm.js";
import { NodeForm } from "./NodeForm.js";

/** The inspector while editing: a form for the selected node, arrow or group. */
export function EditInspector({ selection, ...p }: Omit<FormProps, "id"> & { selection: DiagramSelection }) {
  const Form = selection.kind === "node" ? NodeForm : selection.kind === "edge" ? EdgeForm : GroupForm;
  return (
    <aside className="dg-inspector editing" aria-label="Inspector">
      <Form key={selection.id} id={selection.id} {...p} />
    </aside>
  );
}
