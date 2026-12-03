/**
 * The human an actor works for (decisions.md D48 (5)): an agent's owner (the human an agent token
 * was created for, or who registered the persona), otherwise the actor itself. `row` is the actor's
 * row (`undefined` when it has none). An actor and the agents working for the same human share
 * their personas.
 */
export function principal(id: string, row: { kind: string; owner_id: string | null } | undefined): string {
  return row?.kind === "agent" && row.owner_id ? row.owner_id : id;
}
