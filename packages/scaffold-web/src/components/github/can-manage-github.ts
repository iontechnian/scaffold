import type { Overview } from "../../api";

/**
 * Whether the signed-in caller may change the GitHub connection, so the sidebar shows the screen: a human
 * admin signed in as themselves (decisions.md D63; the server refuses members, agents and personas).
 */
export const canManageGitHub = (you: Overview["you"] | undefined) => !!you && you.role === "admin" && you.kind === "human" && !you.via;
