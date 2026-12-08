// Story fixtures: actors (a human and two agents), as get_overview lists them.
import type { Overview } from "../../api";

export type ActorFixture = Overview["actors"][number];

export function actor(patch: Partial<ActorFixture> & Pick<ActorFixture, "id">): ActorFixture {
  return { kind: "human", display_name: null, description: null, last_seen_at: null, owner: null, ...patch };
}

export const actors: ActorFixture[] = [
  actor({ id: "sam", kind: "human", display_name: "Sam" }),
  actor({ id: "claude-code", kind: "agent", display_name: "Claude Code" }),
  actor({ id: "reviewer", kind: "agent", display_name: "Reviewer" }),
];
