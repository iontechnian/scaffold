import type { DocNode } from "../../api";
import { useDropdown } from "../../hooks/useDropdown";
import { Icon } from "../../util";
import type { DocActions, DocTarget } from "./doc-actions";

/**
 * A doc tree row's menu (DOCS-14): Archive, or on an archived doc Restore and (admins only) Delete
 * permanently. Escape closes it.
 */
export function DocMenu({ node, collection, actions }: { node: DocNode; collection: string; actions: DocActions }) {
  const { ref, onKeyDown, run } = useDropdown();
  const target: DocTarget = { id: node.id, title: node.title, kind: node.kind, collection };
  const item = (icon: string, label: string, fn: () => void, title?: string) => (
    <button className="menu-item" role="menuitem" title={title} onClick={() => run(fn)}>
      <Icon name={icon} size={13} /> {label}
    </button>
  );
  return (
    <details className="dropdown list-menu" ref={ref} onKeyDown={onKeyDown}>
      <summary className="icon-btn reveal" title="Page actions" aria-label={`Actions for ${node.title}`}>
        <Icon name="more" size={13} />
      </summary>
      <div className="menu" role="menu">
        {!node.archived && item("archive", "Archive", () => actions.archive(target), "Hide it and the pages under it from the tree")}
        {node.archived && item("up", "Restore", () => actions.restore(target))}
        {node.archived && actions.admin && item("trash", "Delete permanently", () => actions.remove(target), "Delete it and the pages under it for good")}
      </div>
    </details>
  );
}
