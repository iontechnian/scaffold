import type { Overview } from "../../api";

/**
 * Whether the signed-in caller manages users, so the sidebar shows the Users screen: a human admin signed
 * in as themselves (decisions.md D87 (4); the server refuses members, and agents and personas can't create or reset).
 */
export const canManageUsers = (you: Overview["you"] | undefined) => !!you && you.role === "admin" && you.kind === "human" && !you.via;
