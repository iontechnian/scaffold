import type { TaskLink } from "../../api";
import { CATEGORY_COLOR } from "../../util";

export function LinkList({ links, onOpen }: { links: TaskLink[]; onOpen: (ref: string) => void }) {
  return (
    <ul className="links">
      {links.map((l) => (
        <li key={l.ref} onClick={() => onOpen(l.ref)} className={l.status_category === "done" || l.status_category === "cancelled" ? "closed" : ""}>
          <span className="dot" style={{ background: CATEGORY_COLOR[l.status_category] }} title={l.status} />
          <span className="ref">{l.ref}</span>
          <span className="truncate">{l.title}</span>
          <span className="muted small">{l.status}</span>
        </li>
      ))}
    </ul>
  );
}
