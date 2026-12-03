import type { ActorScope } from "../entities/actor/actor-scope.js";
import { ScaffoldError } from "./errors.js";

/**
 * Refuses the call unless the scope is an admin's (decisions.md D48). `what` names the operation
 * for the message ("Deleting a status"); `cli` is the scaffold-admin command that does the same, when
 * there is one, so the hint says how an admin can run it.
 */
export function requireAdmin(scope: ActorScope, what: string, cli?: string): void {
  if (scope.role === "admin") return;
  const who = scope.via ? `${scope.via} (acting as ${scope.actor.id})` : scope.actor.id;
  throw new ScaffoldError(
    "FORBIDDEN",
    `${what} needs an admin; ${who} is a member.`,
    `Ask an admin to do it${cli ? `, e.g. with \`${cli}\` on the server` : ""}. Admins issue admin tokens with \`scaffold-admin token create <id> --role admin\`.`,
  );
}
