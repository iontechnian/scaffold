import { useEffect, useState } from "react";
import { api, type Overview, type SpaceDTO } from "../../api";
import type { Route } from "../../route";
import { Icon } from "../../util";

interface Props {
  /** Refetches the archived spaces when the overview changes (a space archived or restored). */
  overview: Overview | null;
  route: Route;
  navigate: (r: Partial<Route>) => void;
}

/** The sidebar's "Archived spaces" toggle and, when open, the archived spaces (each opens its settings to unarchive). */
export function ArchivedSpaces({ overview, route, navigate }: Props) {
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<SpaceDTO[]>([]);
  useEffect(() => {
    if (showArchived) api.spaces(true).then((all) => setArchived(all.filter((s) => s.archived)), () => setArchived([]));
  }, [showArchived, overview]);

  return (
    <>
      <button className="nav-item archived-toggle" onClick={() => setShowArchived((v) => !v)}>
        <Icon name="archive" size={13} /> {showArchived ? "Hide archived" : "Archived spaces"}
      </button>
      {showArchived &&
        (archived.length ? (
          archived.map((s) => (
            <button
              key={s.id}
              className={`nav-item list ${route.view === "settings" && route.space === s.key ? "active" : ""}`}
              title="Open settings to unarchive"
              onClick={() => navigate({ view: "settings", space: s.key, list: undefined })}
            >
              <span className="truncate">
                {s.key} · {s.name}
              </span>
            </button>
          ))
        ) : (
          <div className="nav-item list muted">None</div>
        ))}
    </>
  );
}
