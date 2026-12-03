import { useEffect, useState } from "react";
import { api, AuthRequired, type CollectionDTO } from "../api";

/** Docs' collections, reloaded on every live tick (agents add them too). */
export function useCollections(tick: number, onError: (message: string) => void, onAuthRequired: () => void) {
  const [collections, setCollections] = useState<CollectionDTO[] | null>(null);
  useEffect(() => {
    api.collections().then(setCollections, (e) => (e instanceof AuthRequired ? onAuthRequired() : onError(String(e.message ?? e))));
  }, [tick]);
  return collections;
}
