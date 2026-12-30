import type { DocPage } from "../../api";
import type { DocActions } from "./doc-actions";

/**
 * The open doc's Archive button, or on an archived doc Restore and (admins only) Delete permanently
 * (DOCS-14), beside Edit in the doc's header. Archive and Delete ask first, in `DocRemovalDialog`.
 */
export function DocHeaderActions({ doc, actions }: { doc: DocPage; actions: DocActions }) {
  const target = { id: doc.id, title: doc.title, kind: doc.kind, collection: doc.collection };
  if (!doc.archived) {
    return (
      <button className="btn" title="Hide it and the pages under it from the tree; its link keeps working" onClick={() => actions.archive(target)}>
        Archive
      </button>
    );
  }
  return (
    <>
      <button className="btn" onClick={() => actions.restore(target)}>
        Restore
      </button>
      {actions.admin && (
        <button className="btn danger" title="Delete it and the pages under it for good" onClick={() => actions.remove(target)}>
          Delete permanently
        </button>
      )}
    </>
  );
}
