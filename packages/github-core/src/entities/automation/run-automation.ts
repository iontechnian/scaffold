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
    try {
      await handle.services.actors.registerAgent({ ...GITHUB_PERSONA });
    } catch (registering) {
      // Another run registered it first (two runs on a fresh instance): its row is there now. Any
      // other failure surfaces from the retry below, or as the registration's own error.
      try {
        return await handle.actingAs(GITHUB_PERSONA.id);
      } catch {
        throw registering;
      }
    }
    return handle.actingAs(GITHUB_PERSONA.id);
  }
}

/**
 * `runPrAutomation` for an adapter whose own call has already committed (a link, an unlink, a sync
 * pass): a failure of the run must not turn that call into an error, so it is reported to `warn` and
 * returns null. The links it didn't handle stay pending, and the next run, whoever starts it, handles
 * them (github.md §7).
 */
export async function settlePrAutomation<S extends AutomationHostServices>(handle: AutomationHandle<S>, warn: (message: string) => void = console.warn): Promise<AutomationRunDTO | null> {
  try {
    return await runPrAutomation(handle);
  } catch (err) {
    warn(`GitHub PR automation failed (its links stay pending for the next run): ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
