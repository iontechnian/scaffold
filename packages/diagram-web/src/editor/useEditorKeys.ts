import { useEffect, useRef, type RefObject } from "react";

/** What the editor's keys do. */
export interface EditorKeys {
  remove(): void;
  nudge(dx: number, dy: number): void;
  duplicate(): void;
  undo(): void;
  redo(): void;
  clear(): void;
}

/** A key typed into a field, which the field keeps (Backspace deletes text, not the selection). */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * The editor's keyboard (diagram.md §6): Delete or Backspace removes the selection, arrows nudge it
 * (by 10, or 1 with Shift), Ctrl+D duplicates, Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes, Escape
 * clears the selection (Cmd on a Mac). Only while the focus is in the editor or on nothing at all, so
 * typing elsewhere in the app is left alone.
 */
export function useEditorKeys(root: RefObject<HTMLElement | null>, keys: EditorKeys) {
  const current = useRef(keys);
  current.current = keys;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const active = document.activeElement;
      if (active && active !== document.body && !root.current?.contains(active)) return;
      const k = current.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const step = e.shiftKey ? 1 : 10;
      const run = (f: () => void) => {
        e.preventDefault();
        f();
      };
      if (mod && key === "z") return run(e.shiftKey ? k.redo : k.undo);
      if (mod && key === "y") return run(k.redo);
      if (mod && key === "d") return run(k.duplicate);
      if (mod || e.altKey) return;
      if (key === "delete" || key === "backspace") return run(k.remove);
      if (key === "escape") return run(k.clear);
      const arrows: Record<string, [number, number]> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
      const by = arrows[key];
      if (by) run(() => k.nudge(by[0], by[1]));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
