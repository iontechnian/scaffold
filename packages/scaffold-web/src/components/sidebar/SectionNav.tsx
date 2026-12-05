import type { Route } from "../../route";
import { SECTIONS, sectionOf } from "../../sections";
import { Icon } from "../../util";

/** The app's top-level sections (one per tool), above the active section's own navigation; nothing while there is only one. */
export function SectionNav({ route, navigate }: { route: Route; navigate: (r: Partial<Route>) => void }) {
  if (SECTIONS.length < 2) return null;
  const current = sectionOf(route);
  return (
    <nav className="sections" aria-label="Sections">
      {SECTIONS.map((s) => (
        <button
          key={s.id}
          className={`section-tab ${current?.id === s.id ? "active" : ""}`}
          aria-current={current?.id === s.id ? "page" : undefined}
          onClick={() => navigate(s.home)}
        >
          <Icon name={s.icon} size={14} />
          <span>{s.label}</span>
        </button>
      ))}
    </nav>
  );
}
