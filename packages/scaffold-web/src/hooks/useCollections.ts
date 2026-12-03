import { useEffect, useState } from "react";
import { api, AuthRequired, type CollectionDTO } from "../api";

/** Docs' collections while Docs is open (`enabled`), reloaded on every live tick (agents add them too). */
export function useCollections(enabled: boolean, tick: number, onError: (message: string) => void, onAuthRequired: () => void) {
  const [collections, setCollections] = useState<CollectionDTO[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.collections().then(
      (c) => live && setCollections(c),
      (e) => live && (e instanceof AuthRequired ? onAuthRequired() : onError(String(e.message ?? e))),
    );
    return () => {
      live = false;
    };
  }, [enabled, tick]);
  return collections;
}
