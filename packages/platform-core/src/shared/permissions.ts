import type { ActorScope } from "../entities/actor/actor-scope.js";
import { ScaffoldError } from "./errors.js";

/**
 * Refuses the call unless the scope is an admin's (decisions.md D48). `what` names the operation
 * for the message ("Deleting a status"); `cli` is the `scaffold` CLI command that does the same (over
 * HTTP with the admin's token, decisions.md D89 (2)), when there is one, so the hint says how an admin can run it.
 */
export function requireAdmin(scope: ActorScope, what: string, cli?: string): void {
  if (scope.role === "admin") return;
  const who = scope.via ? `${scope.via} (acting as ${scope.actor.id})` : scope.actor.id;
  throw new ScaffoldError(
    "FORBIDDEN",
    `${what} needs an admin; ${who} is a member.`,
    `Ask an admin to do it${cli ? `, e.g. with \`${cli}\`` : ""}. Admins issue admin tokens with \`scaffold token create <id> --issue --role admin\`.`,
  );
}

/**
 * Refuses the call unless a person makes it on their own connection: not an agent, and not a human
 * acting through a persona (decisions.md D50). Secrets (access tokens, the GitHub connection's token)
 * are managed this way, so they never pass through an agent's transcript. `what` names the operation;
 * `hint` says where a person does it instead.
 */
export function requireOwnHuman(scope: ActorScope, what: string, hint: string): void {
  const { actor, via } = scope;
  if (!via && actor.kind === "human") return;
  throw new ScaffoldError("FORBIDDEN", `${what} is for people signed in as themselves; ${via ? `${via} is acting as ${actor.id}` : `${actor.id} is an agent`}.`, hint);
}
