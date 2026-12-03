import { useEffect, useState } from "react";
import { api, AuthRequired, type DocTreeDTO } from "../api";

/** One collection's page tree (no content), reloaded on every live tick; null while loading or with no collection. */
export function useDocTree(collection: string | undefined, tick: number, onError: (message: string) => void, onAuthRequired: () => void) {
  const [tree, setTree] = useState<DocTreeDTO | null>(null);
  useEffect(() => {
    if (!collection) return setTree(null);
    let live = true;
    api.docTree(collection).then(
      (t) => live && setTree(t),
      (e) => live && (e instanceof AuthRequired ? onAuthRequired() : onError(String(e.message ?? e))),
    );
    return () => {
      live = false;
    };
  }, [collection, tick]);
  return tree?.collection.key === collection?.toLowerCase() ? tree : null;
}
