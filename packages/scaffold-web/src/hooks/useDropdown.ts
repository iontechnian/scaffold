import { useEffect, useRef, type KeyboardEvent } from "react";
import { closeOnEscape, closeOnOutsidePress } from "../dropdown";

/**
 * A `<details className="dropdown">` menu's behaviour (SCAFF-13), shared by the sidebar's row menus: a
 * press outside closes it, Escape closes it and refocuses its toggle, and `run` closes it before an item's
 * action. Spread `ref` and `onKeyDown` on the `<details>`.
 */
export function useDropdown() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const press = (e: MouseEvent) => void closeOnOutsidePress(ref.current, e.target);
    document.addEventListener("mousedown", press);
    return () => document.removeEventListener("mousedown", press);
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDetailsElement>) => {
    if (!closeOnEscape(ref.current, e.key)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const run = (fn: () => void) => {
    if (ref.current) ref.current.open = false;
    fn();
  };
  return { ref, onKeyDown, run };
}
