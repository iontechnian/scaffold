/** What principal resolution needs from an actor row. */
export interface PrincipalRow {
  kind: string;
  owner_id: string | null;
}

/** How far an owner chain is followed; real chains are one or two links (persona, agent, human). */
export const MAX_OWNER_DEPTH = 8;

/**
 * The human an actor works for (decisions.md D48 (5)): follow agents' owners until an actor that
 * isn't an agent or has no owner, so a persona an agent registered before it was linked resolves to
 * the agent's human. Shared personas (`shared`) have no owner, whatever their row says. On a cycle or
 * a chain longer than `MAX_OWNER_DEPTH`, the actor is its own principal. `lookup` returns the row of
 * an id (`undefined` when it has none). An actor and the agents working for the same human share
 * their personas.
 */
export async function principal(id: string, lookup: (id: string) => PrincipalRow | undefined | Promise<PrincipalRow | undefined>, shared: ReadonlySet<string> = new Set()): Promise<string> {
  const seen = new Set([id]);
  let current = id;
  for (let depth = 0; depth < MAX_OWNER_DEPTH; depth++) {
    const row = await lookup(current);
    const owner = row?.kind === "agent" && !shared.has(current) ? row.owner_id : null;
    if (!owner) return current;
    if (seen.has(owner)) return id;
    seen.add(owner);
    current = owner;
  }
  return id;
}
