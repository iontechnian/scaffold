// Applies `link-targets.ts` to the current route (SCAFF-15), outside React so it is tested with fake
// timers; `hooks/useLinkTargets.ts` binds it to the app's route and overview.
import type { LinkDescription } from "@scaffold/platform-core";
import type { Overview } from "./api";
import { settledRoute, settleLinkTarget, spaceOfDescription } from "./link-targets";
import type { Route } from "./route";

export interface LinkTargetSettlerDeps {
  /** `api.describeLinks`. */
  describe(uris: string[]): Promise<Record<string, LinkDescription>>;
  /** The route as it is now (the address), read when a patch is applied. */
  current(): Route;
  /** Replaces the route in place with the patch applied. */
  replace(patch: Partial<Route>): void;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}

/** The wait before asking again after a failed describe: 2 s, doubling, at most 30 s. */
export const retryDelay = (failures: number) => Math.min(2000 * 2 ** (failures - 1), 30_000);

/**
 * Settles the route of a list or folder link on ids. A name or id the overview lists is settled at
 * once; an id it doesn't (an archived list or folder) is described through the server. A describe is
 * asked once per link while it is in flight or answered, and its reply is applied whenever it comes,
 * even after the screen re-rendered meanwhile, as long as the route then still needs that link (so a
 * reply never moves a route the user has left). A failed one is asked again after `retryDelay`, or
 * sooner when the route or overview changes; an answered one whose space isn't listed isn't asked again.
 */
export class LinkTargetSettler {
  private readonly asked = new Set<string>();
  private failures = 0;
  private timer: unknown = null;
  private overview: Overview | null = null;
  private closed = false;

  constructor(private readonly deps: LinkTargetSettlerDeps) {}

  /** Called whenever the route or overview changes. */
  update(overview: Overview | null): void {
    this.overview = overview;
    const route = this.deps.current();
    const fix = settleLinkTarget(route, overview);
    if (!fix || this.closed) return;
    if ("settle" in fix) return this.deps.replace(settledRoute(route, fix.settle));
    const uri = fix.describe;
    if (this.asked.has(uri)) return;
    this.asked.add(uri);
    this.deps.describe([uri]).then(
      (found) => {
        this.failures = 0;
        const now = this.deps.current();
        const still = settleLinkTarget(now, this.overview);
        const space = !this.closed && this.overview && still && "describe" in still && still.describe === uri ? spaceOfDescription(found[uri], this.overview) : null;
        if (space) this.deps.replace(settledRoute(now, space));
      },
      () => {
        // The board shows what it can without the space meanwhile, as for any unknown target.
        this.asked.delete(uri);
        this.failures += 1;
        this.retryLater();
      },
    );
  }

  /** Lets replies and retries through again (mounted; StrictMode mounts twice). */
  open(): void {
    this.closed = false;
  }

  /** Stops retries and drops replies arriving while closed (unmounted). */
  close(): void {
    this.closed = true;
    this.clearRetry();
  }

  private retryLater(): void {
    if (this.closed) return;
    this.clearRetry();
    const set = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.timer = set(() => {
      this.timer = null;
      this.update(this.overview);
    }, retryDelay(this.failures));
  }

  private clearRetry(): void {
    if (this.timer === null) return;
    (this.deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = null;
  }
}
