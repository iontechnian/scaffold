/**
 * The built-in agent persona the PR automation acts as (docs/suite/github.md §7, decisions.md D67):
 * shared (`githubModule.sharedPersonas`), so nobody owns it, and an agent, so the evidence gate
 * holds for it like for any agent (D46). `runPrAutomation` registers it on first use.
 */
export const GITHUB_PERSONA = {
  id: "github",
  display_name: "GitHub",
  description: "Moves tasks when their linked pull requests open or merge (the GitHub process settings)",
} as const;
