import { ScaffoldError } from "@scaffold/platform-core";
import type { AutomationRunDTO } from "./automation-run.dto.js";
import type { AutomationTaskerServices } from "./automation-services.port.js";
import { GITHUB_PERSONA } from "./github-persona.js";
import type { PrAutomationService } from "./pr-automation.js";

/** The services `runPrAutomation` needs on a handle: the platform's persona registration, GitHub's runner and Tasker's. */
export interface AutomationHostServices extends AutomationTaskerServices {
  prAutomation: Pick<PrAutomationService, "run">;
  actors: { registerAgent(input: { id: string; display_name: string; description?: string }): Promise<unknown> };
}

/** A handle, typed structurally like platform-mcp's `McpHandle`: a `Scaffold` (base or a caller's) fits. */
export interface AutomationHandle<S extends AutomationHostServices = AutomationHostServices> {
  services: S;
  actingAs(personaId: string): Promise<{ services: S }>;
}

/**
 * Runs the PR automation as the `github` persona (github.md §7, decisions.md D67). Called by the
 * adapters after a call that may have changed links (the poller after each pass with the server's
 * base handle, sync now and link/unlink with the caller's), since services hold a scope and can't
 * switch persona. `actingAs` records the handle's actor (or its `via`) as `via`, so the moves show
 * who triggered them. The persona is registered (shared, no owner) the first time it is needed.
 */
export async function runPrAutomation<S extends AutomationHostServices>(handle: AutomationHandle<S>): Promise<AutomationRunDTO> {
  const github = await actAsGitHub(handle);
  return github.services.prAutomation.run(github.services);
}

async function actAsGitHub<S extends AutomationHostServices>(handle: AutomationHandle<S>): Promise<{ services: S }> {
  try {
    return await handle.actingAs(GITHUB_PERSONA.id);
  } catch (err) {
    if (!(err instanceof ScaffoldError) || err.code !== "NOT_FOUND") throw err;
    await handle.services.actors.registerAgent({ ...GITHUB_PERSONA });
    return handle.actingAs(GITHUB_PERSONA.id);
  }
}
