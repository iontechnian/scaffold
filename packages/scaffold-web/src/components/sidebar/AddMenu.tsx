import { useEffect, useRef } from "react";
import { Icon } from "../../util";

export interface AddItem {
  label: string;
  /** An `Icon` name. */
  icon: string;
  onClick: () => void;
}

/** The "+" on a space or folder row (SCAFF-6): a menu of what can be created there (a list, a collection, a folder). */
export function AddMenu({ title, items }: { title: string; items: AddItem[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const run = (fn: () => void) => {
    if (ref.current) ref.current.open = false;
    fn();
  };
  return (
    <details className="dropdown list-menu add-menu" ref={ref}>
      <summary className="icon-btn reveal" title={title} aria-label={title}>
        <Icon name="plus" size={13} />
      </summary>
      <div className="menu" role="menu">
        {items.map((it) => (
          <button key={it.label} className="menu-item" role="menuitem" onClick={() => run(it.onClick)}>
            <Icon name={it.icon} size={13} /> {it.label}
          </button>
        ))}
      </div>
    </details>
  );
}
