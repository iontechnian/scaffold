import { useEffect, useRef, useState } from "react";
import { api, AuthRequired, type CollectionDTO } from "../api";

/**
 * Docs' collections, which the sidebar shows in their spaces on every screen (SCAFF-6), reloaded on every live tick
 * (agents add them too). A failure is reported once, not again on each tick while it keeps failing the same way.
 */
export function useCollections(tick: number, onError: (message: string) => void, onAuthRequired: () => void) {
  const [collections, setCollections] = useState<CollectionDTO[] | null>(null);
  const reported = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    api.collections().then(
      (c) => {
        if (!live) return;
        reported.current = null;
        setCollections(c);
      },
      (e) => {
        if (!live) return;
        if (e instanceof AuthRequired) return onAuthRequired();
        const message = String(e.message ?? e);
        if (message === reported.current) return;
        reported.current = message;
        onError(message);
      },
    );
    return () => {
      live = false;
    };
  }, [tick]);
  return collections;
}
