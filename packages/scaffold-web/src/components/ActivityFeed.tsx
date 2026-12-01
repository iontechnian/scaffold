import { useEffect, useState } from "react";
import { api, type ActivityDTO, type Overview } from "../api";
import { Avatar, timeAgo } from "../util";

export function ActivityFeed({ tick, actors, openTask }: { tick: number; actors: Overview["actors"]; openTask: (ref: string) => void }) {
  const [entries, setEntries] = useState<ActivityDTO[]>([]);
  const kinds = new Map(actors.map((a) => [a.id, a]));

  useEffect(() => {
    api.activity({ limit: 200 }).then((r) => setEntries([...r.entries].reverse()));
  }, [tick]);

  if (!entries.length) return <div className="empty small">No activity yet.</div>;

  const byDay = new Map<string, ActivityDTO[]>();
  for (const e of entries) {
    const day = new Date(e.created_at).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }

  return (
    <div className="feed">
      {[...byDay].map(([day, items]) => (
        <section key={day}>
          <h3 className="feed-day">{day}</h3>
          <ul>
            {items.map((e) => (
              <ActivityRow key={e.id} entry={e} kind={kinds.get(e.actor)?.kind} name={kinds.get(e.actor)?.display_name} openTask={openTask} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function ActivityRow({ entry: e, kind, name, openTask }: { entry: ActivityDTO; kind?: string; name?: string | null; openTask?: (ref: string) => void }) {
  // Make the task ref inside the summary clickable.
  const parts = e.task_ref && openTask ? e.summary.split(e.task_ref) : [e.summary];
  return (
    <li className="activity">
      <Avatar id={e.actor} kind={kind} name={name} size={22} />
      <div className="activity-body">
        <span>
          {parts.map((p, i) => (
            <span key={i}>
              {p}
              {i < parts.length - 1 && (
                <button className="link" onClick={() => openTask!(e.task_ref!)}>
                  {e.task_ref}
                </button>
              )}
            </span>
          ))}
        </span>
        <span className="activity-meta">
          {e.via && <span className="via" title="Performed through this connection">via {e.via}</span>}
          <time title={new Date(e.created_at).toLocaleString()}>{timeAgo(e.created_at)}</time>
        </span>
      </div>
    </li>
  );
}
