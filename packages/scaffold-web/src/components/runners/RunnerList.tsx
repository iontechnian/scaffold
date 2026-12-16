import type { RunnerDTO } from "../../api";
import { RunnerStatusBadge } from "./RunnerStatusBadge";

interface Props {
  runners: readonly RunnerDTO[];
  /** The selected runner's name. */
  selected: string | undefined;
  onSelect: (name: string) => void;
}

/** The Runners screen's list of runners: name, status, version and sandbox; one is selected. */
export function RunnerList({ runners, selected, onSelect }: Props) {
  return (
    <ul className="runner-list" aria-label="Runners">
      {runners.map((r) => (
        <li key={r.id}>
          <button className={`runner-list-item${r.name === selected ? " on" : ""}`} aria-current={r.name === selected ? "true" : undefined} onClick={() => onSelect(r.name)}>
            <span className="runner-list-name">{r.name}</span>
            <RunnerStatusBadge status={r.status} />
            <span className="runner-list-meta">
              v{r.version}
              {r.sandbox ? ` · ${r.sandbox}` : ""}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
