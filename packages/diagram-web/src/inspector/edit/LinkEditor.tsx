import type { DiagramEnv } from "../../env.js";
import { LinkList } from "../LinkList.js";
import { LinkPicker } from "./LinkPicker.js";

/** A node's or arrow's links while editing: the titled list, each with a remove button, and the picker. */
export function LinkEditor({ uris, env, onSave }: { uris: readonly string[]; env: DiagramEnv; onSave: (links: string[] | null) => void }) {
  const remove = (i: number) => {
    const rest = uris.filter((_, j) => j !== i);
    onSave(rest.length ? rest : null);
  };
  return (
    <section className="dg-links editing">
      {uris.length > 0 ? <LinkList uris={uris} env={env} onRemove={remove} /> : <h4>Links</h4>}
      <LinkPicker env={env} onAdd={(uri) => !uris.includes(uri) && onSave([...uris, uri])} />
    </section>
  );
}
