import { useEffect, useRef, useState } from "react";
import { api, AuthRequired } from "../api";
import { refreshTaskBlocks } from "../task-block-refresh";

/** Polls the activity log so changes made by agents (via MCP) show up live. */
export function useLiveTick(): [number, () => void] {
  const [tick, setTick] = useState(0);
  const cursor = useRef<string | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const res = await api.activity({ since: cursor.current || undefined, limit: 200 });
        if (cursor.current === null) cursor.current = res.cursor ?? "";
        else if (res.entries.length) {
          cursor.current = res.cursor ?? cursor.current;
          setTick((t) => t + 1);
        }
      } catch (e) {
        if (e instanceof AuthRequired) return; // App shows the sign-in screen and remounts us afterwards
        /* server restarting; try again */
      }
      if (!stopped) timer = setTimeout(poll, 2500);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  // Pages' task lists read their tasks again with every move (docs.md §10.5).
  useEffect(() => {
    if (tick) refreshTaskBlocks();
  }, [tick]);
  return [tick, () => setTick((t) => t + 1)];
}
