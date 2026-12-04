import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import type { DiagramEnv } from "../../env.js";
import type { DiagramSelection } from "../../selection.js";

/** What every editing inspector gets: the local diagram, the app's environment, and a way to edit it. */
export interface FormProps {
  doc: DiagramDocument;
  env: DiagramEnv;
  id: string;
  edit: (ops: DiagramOp[]) => void;
  onSelect: (sel: DiagramSelection) => void;
  onClose: () => void;
}

/** A text field's value as an update: blank clears it (null). */
export const orNull = (v: string) => (v.trim() ? v : null);

/** The groups something may be put in, by label (leaving out `except`, a group and those inside it). */
export function groupOptions(doc: DiagramDocument, except: ReadonlySet<string> = new Set()) {
  return doc.groups.filter((g) => !except.has(g.id)).map((g) => ({ value: g.id, label: g.label }));
}
