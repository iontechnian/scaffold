import { useState } from "react";
import { api, type Overview, type TaskDetail } from "../../api";
import { Avatar, Markdown, timeAgo } from "../../util";
import { ActivityRow } from "../ActivityFeed";
import { CommentComposer } from "./CommentComposer";

type ActorInfo = Overview["actors"][number];

/** The drawer's bottom tabs: comments (with the composer) and the task's recent activity. */
export function TaskConversation({ task, actors: kinds, onChanged }: { task: TaskDetail; actors: Map<string, ActorInfo>; onChanged: () => void }) {
  const [tab, setTab] = useState<"comments" | "activity">("comments");
  return (
    <>
      <div className="tabs">
        <button className={tab === "comments" ? "on" : ""} onClick={() => setTab("comments")}>
          Comments <span className="count">{task.comments.length}</span>
        </button>
        <button className={tab === "activity" ? "on" : ""} onClick={() => setTab("activity")}>
          Activity
        </button>
      </div>
      {tab === "comments" ? (
        <div className="comments">
          {task.comments.map((c) => (
            <div key={c.id} className={`comment kind-${c.kind}`}>
              <div className="comment-head">
                <Avatar id={c.author} kind={c.author_kind} size={22} />
                <b title={c.author}>{kinds.get(c.author)?.display_name || c.author}</b>
                {c.via && <span className="via">via {c.via}</span>}
                {c.kind !== "comment" && <span className={`kind-badge ${c.kind}`}>{c.kind}</span>}
                <time title={new Date(c.created_at).toLocaleString()}>{timeAgo(c.created_at)}</time>
              </div>
              <Markdown text={c.body} />
            </div>
          ))}
          <CommentComposer
            onPost={async (body, kind) => {
              await api.addComment(task.ref, body, kind);
              onChanged();
            }}
          />
        </div>
      ) : (
        <ul className="activity-list">
          {[...task.recent_activity].reverse().map((e) => (
            <ActivityRow key={e.id} entry={e} kind={kinds.get(e.actor)?.kind} name={kinds.get(e.actor)?.display_name} />
          ))}
        </ul>
      )}
    </>
  );
}
