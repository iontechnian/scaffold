import { useDropdown } from "../../hooks/useDropdown";
import { Icon } from "../../util";

export interface AddItem {
  label: string;
  /** An `Icon` name. */
  icon: string;
  onClick: () => void;
}

/** The "+" on a space or folder row (SCAFF-6): a menu of what can be created there (a list, a collection, a folder). Escape closes it. */
export function AddMenu({ title, items }: { title: string; items: AddItem[] }) {
  const { ref, onKeyDown, run } = useDropdown();
  return (
    <details className="dropdown list-menu add-menu" ref={ref} onKeyDown={onKeyDown}>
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
