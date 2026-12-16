import type { RunDTO } from "@scaffold/runner-core";
import { RUNNER_HEARTBEAT_INTERVAL_MS } from "@scaffold/runner-core";
import { RunPipeline } from "./run/pipeline.js";
import { isTransient } from "./scaffold/transient.js";
import { RunContext, type RunnerDeps } from "./run/run-context.js";
import { park } from "./run/park.js";
import { WaitingRun } from "./run/waiting-run.js";

/** Errors in a row on one run before the runner parks it rather than retrying it forever. */
export const MAX_RUN_ERRORS = 3;

/** How often the lease of the task being worked on is renewed while a stage runs (a build or a CI wait can outlast it). */
export const LEASE_RENEW_MS = 10 * 60_000;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/**
 * The runner (runner.md §5, RUN-5): registers, heartbeats, and on each poll resumes its active run,
 * checks its waiting runs, then claims the next released task, one at a time (D76 (1): concurrency
 * 1 until RUN-6; waiting runs don't count). Everything it needs to carry on is in scaffold, so a
 * restart reads its open runs back.
 */
export class Runner {
  private readonly pipeline: RunPipeline;
  private readonly waiting: WaitingRun;
  private readonly stopper = new AbortController();
  private readonly errors = new Map<string, number>();
  private actorId: string | null = null;

  constructor(
    private readonly deps: RunnerDeps,
    private readonly version: string,
  ) {
    this.pipeline = new RunPipeline(deps);
    this.waiting = new WaitingRun(deps);
  }

  get stopped() {
    return this.stopper.signal.aborted;
  }

  /** Stops after the current step; the agent running, if any, is aborted and its stage resumed by the next start. */
  stop() {
    this.stopper.abort();
    this.deps.agents.abort();
  }

  async register(): Promise<void> {
    const { api, config, log } = this.deps;
    const r = await api.register({ name: config.name, version: this.version, sandbox: config.sandbox });
    this.actorId = r.actor;
    log.info(`runner ${r.name} registered on ${config.scaffoldUrl} as ${r.actor}; spaces: ${r.spaces.map((s) => s.key).join(", ") || "none yet (an admin assigns them)"}`);
  }

  /**
   * Beats every 30 s until stopped, and renews the lease of the task being worked on every
   * LEASE_RENEW_MS, since one stage (a build, a CI wait) may outlast it. Misses are logged, never fatal.
   */
  heartbeats(): void {
    const { api, config, log } = this.deps;
    const beat = () => api.heartbeat(config.name).catch((e) => log.error(`heartbeat failed: ${(e as Error).message}`));
    const renew = () => {
      const ref = this.pipeline.current;
      if (ref) api.claimTask(ref, config.leaseMinutes).catch((e) => log.error(`${ref}: lease not renewed: ${(e as Error).message}`));
    };
    const timers = [setInterval(beat, RUNNER_HEARTBEAT_INTERVAL_MS), setInterval(renew, LEASE_RENEW_MS)];
    for (const t of timers) t.unref();
    this.stopper.signal.addEventListener("abort", () => timers.forEach(clearInterval), { once: true });
  }

  /** One poll. True when it did work, so the loop polls again at once. */
  async tick(): Promise<boolean> {
    const { api, config, log } = this.deps;
    const open = await api.openRuns(config.name);
    for (const run of open.filter((r) => r.status === "active")) {
      await this.guard(run, () => this.pipeline.drive(run.id, () => this.stopped));
      return true;
    }
    for (const run of open.filter((r) => r.status === "waiting")) {
      if (this.stopped) return false;
      // A failed poll (GitHub or git unreachable) changes nothing and is retried next time, so it
      // isn't counted; once the poll made the run active, its work is.
      const outcome = await this.waiting.poll(run).catch((e) => {
        if (isTransient(e)) throw e;
        log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: waiting poll failed: ${(e as Error).message}`);
        return "unchanged" as const;
      });
      if (outcome !== "active") continue;
      await this.guard(run, () => this.pipeline.drive(run.id, () => this.stopped));
      return true;
    }
    if (this.stopped) return false;
    const busy = new Set(open.map((r) => r.task.id));
    const work = await api.work(config.name);
    for (const space of work.spaces) {
      for (const task of space.tasks) {
        if (busy.has(task.id) || (task.lease_owner && task.lease_owner !== this.actorId)) continue;
        const claim = await api.claimTask(task.ref, config.leaseMinutes).catch((e) => {
          log.info(`${task.ref} not claimed: ${(e as Error).message}`);
          return null;
        });
        if (!claim?.claimed) continue;
        const run = await api.openRun(config.name, { task: task.ref });
        log.info(`${task.ref}: claimed; run ${run.attempt} opened (${space.runner_merges_prs ? "runner merges" : "person merges"})`);
        await this.guard(run, () => this.pipeline.drive(run.id, () => this.stopped));
        return true;
      }
    }
    return false;
  }

  /**
   * Runs one run's work outside its stages' own error handling; an error other than a transient
   * scaffold one (unreachable, 5xx) is counted, and after MAX_RUN_ERRORS in a row the run is parked with it.
   */
  private async guard(run: RunDTO, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      this.errors.delete(run.id);
    } catch (e) {
      if (isTransient(e)) throw e;
      const n = (this.errors.get(run.id) ?? 0) + 1;
      this.errors.set(run.id, n);
      this.deps.log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: ${(e as Error).message} (${n} of ${MAX_RUN_ERRORS})`);
      if (n < MAX_RUN_ERRORS) return;
      this.errors.delete(run.id);
      const fresh = await this.deps.api.getRun(run.id);
      if (!fresh.open) return;
      for (const s of fresh.stages.filter((st) => st.status === "running")) await this.deps.api.updateStage(fresh.id, s.id, { status: "failed", summary: "stopped by repeated errors" });
      await park(new RunContext(this.deps, await this.deps.api.getRun(run.id), await this.deps.api.getTask(run.task.id)), `the runner hit the same error ${MAX_RUN_ERRORS} times: ${(e as Error).message}`);
    }
  }

  /** Registers, beats and polls until stopped. Scaffold errors are logged and retried at the next poll. */
  async loop(): Promise<void> {
    const { config, log } = this.deps;
    for (;;) {
      try {
        await this.register();
        break;
      } catch (e) {
        log.error(`registering failed: ${(e as Error).message}`);
        await sleep(config.pollSeconds * 1000, this.stopper.signal);
        if (this.stopped) return;
      }
    }
    this.heartbeats();
    while (!this.stopped) {
      let worked = false;
      try {
        worked = await this.tick();
      } catch (e) {
        log.error(`poll failed: ${(e as Error).message}`);
      }
      if (!worked) await sleep(config.pollSeconds * 1000, this.stopper.signal);
    }
    log.info("runner stopped");
  }
}
