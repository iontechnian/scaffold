import { useEffect, useState } from "react";
import { api, AuthRequired, type DocTreeDTO } from "../api";

/** One collection's page tree (no content), reloaded on every live tick; null while loading or with no collection. `includeArchived` adds the archived docs (DOCS-14). */
export function useDocTree(collection: string | undefined, includeArchived: boolean, tick: number, onError: (message: string) => void, onAuthRequired: () => void) {
  const [tree, setTree] = useState<DocTreeDTO | null>(null);
  useEffect(() => {
    if (!collection) return setTree(null);
    let live = true;
    api.docTree(collection, includeArchived).then(
      (t) => live && setTree(t),
      (e) => live && (e instanceof AuthRequired ? onAuthRequired() : onError(String(e.message ?? e))),
    );
    return () => {
      live = false;
    };
  }, [collection, includeArchived, tick]);
  return tree?.collection.key === collection?.toLowerCase() ? tree : null;
}
