import type { CollectionDTO } from "../../api";
import { Icon } from "../../util";
import { CollectionRow } from "./CollectionRow";
import type { SidebarDocs } from "./sidebar-docs";

/**
 * The collections that belong to no listed space (none set, or an archived or deleted one), at the
 * bottom of the Spaces list (SCAFF-6), so every collection stays reachable from the sidebar.
 */
export function NoSpaceGroup({ collections, docs }: { collections: CollectionDTO[]; docs: SidebarDocs }) {
  if (!collections.length) return null;
  return (
    <div className="space-group no-space-group">
      <div className="nav-item no-space" title="Collections that belong to no space">
        <Icon name="book" size={13} />
        <span className="truncate">No space</span>
      </div>
      {collections.map((c) => (
        <CollectionRow key={c.id} collection={c} docs={docs} />
      ))}
    </div>
  );
}
