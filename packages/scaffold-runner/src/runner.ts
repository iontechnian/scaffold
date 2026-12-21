import type { RunDTO, SandboxDTO } from "@scaffold/runner-core";
import { applySandboxSettings } from "./config/sandbox-settings.js";
import { ScaffoldApiError } from "./scaffold/scaffold-api.js";
import { RUNNER_HEARTBEAT_INTERVAL_MS } from "@scaffold/runner-core";
import { RunPipeline } from "./run/pipeline.js";
import { isTransient } from "./scaffold/transient.js";
import { Reachability } from "./scaffold/reachability.js";
import { RunContext, type RunnerDeps } from "./run/run-context.js";
import { park } from "./run/park.js";
import { budgetLine } from "./run/budget.js";
import { renewLease } from "./run/task-signal.js";
import { ScopedAgents } from "./agents/scoped-agents.js";
import { PausingAgents, UsagePause } from "./agents/usage-limit.js";
import { OverlapGate, isBuilding } from "./run/overlap-gate.js";
import { WaitingRun, type WaitingWork } from "./run/waiting-run.js";

/** Errors in a row on one run before the runner parks it rather than retrying it forever. */
export const MAX_RUN_ERRORS = 3;

/** How often the lease of each task being worked on is renewed while a stage runs (a build or a CI wait can outlast it). */
export const LEASE_RENEW_MS = 10 * 60_000;

/**
 * Released tasks a poll considers beside tasks being built (RUN-19): each may cost an
 * overlapping-tasks decision per task being built, the first time. The rest wait for a later poll.
 */
export const MAX_CANDIDATES_BESIDE = 5;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/** One run being driven, with its own agents so a person moving its task stops only its agent. */
interface Slot {
  pipeline: RunPipeline;
  agents: ScopedAgents;
  /** True when the drive went through; rejects with a transient scaffold error. */
  done: Promise<boolean>;
}

/**
 * The runner (runner.md §5, RUN-5): registers, heartbeats, and on each poll ends runs whose task is
 * gone, resumes its active runs, checks its waiting runs, then claims released tasks. It drives up
 * to `concurrency` runs at once (RUN-19, D76 (1)), each in the background with its own pipeline and
 * agents; a task starts beside one being built only when the overlapping-tasks decision says
 * `parallel` (`overlap-gate.ts`). Waiting runs don't count, but one made active again (a catch-up,
 * changes requested) takes a place while it is driven, and an active run waiting out a retry after a
 * failed drive keeps its place (`taken`) and counts for the gate. Everything it needs to carry on is in
 * scaffold, so a restart reads its open runs back.
 */
export class Runner {
  private readonly waiting: WaitingRun;
  private readonly stopper = new AbortController();
  private readonly errors = new Map<string, number>();
  private readonly slots = new Map<string, Slot>();
  /**
   * A run whose drive hit an error, or whose waiting work changed nothing, isn't driven again before
   * `at` (a poll interval later), so its errors don't come in a burst and the loop doesn't spin.
   * `holds`: the run may be active (its drive failed), so it keeps its place while it waits
   * (`taken`); a waiting run's work that failed or changed nothing leaves it waiting, which holds none.
   */
  private readonly retryAt = new Map<string, { at: number; holds: boolean }>();
  private actorId: string | null = null;
  /** Set when a drive ends well, so the loop polls again at once instead of resting. */
  private woken = false;
  private wakeUp: (() => void) | null = null;
  /** Shared by the registration, the heartbeat and the poll loop, so an outage is logged once and its end once (RUN-21). */
  readonly reachability: Reachability;
  /**
   * The account's usage limit (RUN-26), met by any run's agent: until it resets the runner claims
   * nothing, drives no run and starts no agent, and the stage the limit stopped (left `skipped`) is
   * resumed afterwards. Kept in memory: after a restart the next agent meets the limit again.
   */
  readonly pause: UsagePause;
  /** The `until` of the pause last logged, so a pause is logged once as it starts and once as it ends. */
  private pauseLogged: string | null = null;
  /**
   * The active runs a pause stopped between steps (run id to task ref): their slots are gone, but
   * their tasks stay leased to the runner through the pause (`renewLeases`), which can outlast a
   * lease (a five-hour limit against the default 120 minutes). Cleared once the pause ends.
   */
  private readonly held = new Map<string, string>();

  constructor(
    private readonly deps: RunnerDeps,
    private readonly version: string,
    now: () => number = Date.now,
  ) {
    this.pause = new UsagePause(now);
    this.waiting = new WaitingRun(deps);
    this.reachability = new Reachability(deps.log, deps.config.scaffoldUrl, now);
  }

  get stopped() {
    return this.stopper.signal.aborted;
  }

  /** The refs of the tasks being driven now. */
  get driving(): string[] {
    return [...this.slots.values()].map((s) => s.pipeline.current).filter((r): r is string => !!r);
  }

  /** Stops after the current steps; the agents running, if any, are aborted and their stages resumed by the next start. */
  stop() {
    this.stopper.abort();
    this.deps.agents.abort();
  }

  /**
   * Registers with scaffold. When `config.sandbox` names a stored definition, its settings are taken
   * first (`applySandboxSettings`: a `SCAFFOLD_RUNNER_*` variable that is set still wins) and its
   * version is reported as `sandbox_version` (RUN-18, D83 (6)). A definition that can't be read (not
   * stored, a name outside the rule, a server without the route) is logged, and the runner registers
   * without a version on the environment's settings; only a transient error reading it (`isTransient`)
   * fails the registration, which the loop retries.
   */
  async register(): Promise<void> {
    const { api, config, log } = this.deps;
    const definition = config.sandbox ? await this.sandboxDefinition(config.sandbox) : null;
    // The budgets it enforces (RUN-12, D85), for the Runners screen; a server older than RUN-12 ignores them.
    const budgets = { run_budget_usd: config.runBudgetUsd, task_budget_usd: config.taskBudgetUsd };
    const r = await api.register({ name: config.name, version: this.version, sandbox: config.sandbox, ...(definition ? { sandbox_version: definition.version } : {}), ...budgets });
    this.actorId = r.actor;
    log.info(`runner ${r.name} registered on ${config.scaffoldUrl} as ${r.actor} (up to ${config.concurrency} at once; ${budgetLine(config)}); spaces: ${r.spaces.map((s) => s.key).join(", ") || "none yet (an admin assigns them)"}`);
  }

  /** Reads the runner's sandbox definition and applies its settings, or null when it isn't stored. */
  private async sandboxDefinition(name: string): Promise<SandboxDTO | null> {
    const { api, config, log } = this.deps;
    let definition: SandboxDTO;
    try {
      definition = await api.sandbox(name);
    } catch (e) {
      // Only a blip (unreachable, 5xx, 429) fails the registration, for the loop to retry. Any other
      // answer means this name gets no definition, now or on a retry: a scaffold without the route
      // (before RUN-9: a plain 404, HTTP_404), or a SCAFFOLD_RUNNER_SANDBOX label that can't name one
      // (VALIDATION, or HTTP_404 when it holds a "/"). The runner still registers, as before RUN-18.
      if (!(e instanceof ScaffoldApiError) || isTransient(e)) throw e;
      const fallback = "registering without its version, on the SCAFFOLD_RUNNER_* settings and their defaults";
      if (e.code === "NOT_FOUND") log.error(`sandbox definition "${name}" isn't stored in scaffold (scaffold-admin sandbox apply --file <definition>.json); ${fallback}`);
      else if (e.code === "HTTP_404") log.error(`sandbox definition "${name}" can't be read: scaffold has no GET /api/sandboxes/:name for it (a server older than RUN-9, or a name with a "/"); ${fallback}`);
      else log.error(`sandbox definition "${name}" can't be read (${e.code}: ${e.message}${e.hint ? `; ${e.hint}` : ""}); ${fallback}`);
      return null;
    }
    const applied = applySandboxSettings(config, definition.runner_settings);
    for (const w of applied.warnings) log.error(`sandbox definition "${name}" v${definition.version}: ${w}`);
    log.info(`sandbox definition "${name}" v${definition.version}: ${applied.changed.length ? applied.changed.join("; ") : "settings unchanged"}`);
    return definition;
  }

  /** Beats every 30 s until stopped, and renews the leases every LEASE_RENEW_MS (`renewLeases`). Misses are logged, never fatal. */
  heartbeats(): void {
    const timers = [setInterval(() => void this.beat(), RUNNER_HEARTBEAT_INTERVAL_MS), setInterval(() => void this.renewLeases(), LEASE_RENEW_MS)];
    for (const t of timers) t.unref();
    this.stopper.signal.addEventListener("abort", () => timers.forEach(clearInterval), { once: true });
  }

  /**
   * Renews the lease of each task being driven, since one stage (a build, a CI wait) may outlast
   * it. A task a person moved out of in progress (or review, for a waiting PR being caught up) isn't
   * renewed, and only that run's agent is stopped: its stage is left to resume, and the pipeline
   * then ends the run (`task-signal.ts`). The tasks of runs a usage limit holds between steps
   * (`held`) are renewed too, for the whole pause (RUN-26). Failures are logged.
   */
  async renewLeases(): Promise<void> {
    const { log } = this.deps;
    if (!this.pause.active) this.held.clear();
    await Promise.all([
      // Runs a usage limit holds between steps: their leases are kept; a task a person moved
      // meanwhile isn't renewed, and the pipeline ends its run once the pause is over.
      ...[...this.held].map(async ([id, ref]) => {
        if (this.slots.has(id)) return;
        try {
          const moved = await renewLease(this.deps, ref);
          if (!moved) return;
          log.info(`${ref}: ${moved}; its run ends once the usage limit resets`);
          this.held.delete(id);
        } catch (e) {
          log.error(`${ref}: lease not renewed: ${(e as Error).message}`);
        }
      }),
      ...[...this.slots.values()].map(async (slot) => {
        const ref = slot.pipeline.current;
        if (!ref) return;
        try {
          const moved = await renewLease(this.deps, ref);
          if (!moved || slot.pipeline.current !== ref) return;
          log.info(`${ref}: ${moved}; stopping its agent`);
          slot.agents.abort();
        } catch (e) {
          log.error(`${ref}: lease not renewed: ${(e as Error).message}`);
        }
      }),
    ]);
  }

  /**
   * The places taken: the runs being driven, and the runs whose drive failed and that wait out
   * their retry (`retryAt` with `holds`), so a backed-off active run isn't overtaken by a new task
   * (D76 (1)). An entry for a run that has ended since holds its place at most a poll interval.
   */
  private get taken() {
    const now = Date.now();
    let held = 0;
    for (const [id, r] of this.retryAt) if (r.holds && r.at > now && !this.slots.has(id)) held++;
    return this.slots.size + held;
  }

  private get free() {
    return this.taken < this.deps.config.concurrency;
  }

  private backedOff(run: RunDTO) {
    return (this.retryAt.get(run.id)?.at ?? 0) > Date.now();
  }

  private retryLater(run: RunDTO, holds: boolean) {
    this.retryAt.set(run.id, { at: Date.now() + this.deps.config.pollSeconds * 1000, holds });
  }

  /**
   * Drives a run in the background, in a slot of its own; a waiting run's work (`WaitingRun.work`)
   * is done there first. That work failing before the run is active again (GitHub or git
   * unreachable) changes nothing and is only logged, as a failed waiting poll is; once the run is
   * active, its errors count.
   */
  private launch(run: RunDTO, work?: WaitingWork): Promise<boolean> {
    const agents = new ScopedAgents(this.pausing().agents);
    const deps = { ...this.deps, agents };
    const pipeline = new RunPipeline(deps);
    const label = `run ${run.attempt} of ${run.task.ref ?? run.task.id}`;
    const drive = async () => {
      if (work) {
        // The lease is renewed while the work runs (a changes-requested follow-up is a build).
        pipeline.current = run.task.ref;
        const outcome = await new WaitingRun(deps).work(run, work).catch((e) => {
          if (isTransient(e)) throw e;
          this.deps.log.error(`${label}: ${work} failed: ${(e as Error).message}`);
          return "failed" as const;
        });
        pipeline.current = null;
        if (outcome === "unchanged" || outcome === "failed") {
          // Tried again a poll interval later, like a failed waiting poll, and not counted. Unchanged
          // (the task couldn't be claimed: a person holds its lease) isn't work either, or the loop
          // would launch the same work again at once, poll after poll.
          this.retryLater(run, false);
          return false;
        }
        if (outcome === "ended") return true;
      }
      // A usage limit met by this run's agent, or another's, stops the drive before its next step.
      await pipeline.drive(run.id, () => this.stopped || this.pause.active);
      if (this.pause.active && !this.stopped && run.task.ref) {
        const fresh = await this.deps.api.getRun(run.id);
        if (fresh.open && fresh.status === "active") this.held.set(run.id, run.task.ref);
      }
      return true;
    };
    const done = this.guard(run, drive).finally(() => this.slots.delete(run.id));
    this.slots.set(run.id, { pipeline, agents, done });
    done.then(
      (ok) => ok && this.wake(),
      (e) => this.deps.log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: ${(e as Error).message}; the next poll tries again`),
    );
    return done;
  }

  /**
   * One poll, which starts drives and doesn't wait for them: true when it did work, so the loop
   * polls again at once (to fill the other places); false when nothing was to be done.
   */
  async poll(): Promise<boolean> {
    return (await this.pollOnce()).worked;
  }

  /**
   * One poll, then waits until every run being driven is waiting, ended or stopped: true when the
   * poll did work and the drives it started went through, false when nothing was to be done or a
   * drive hit an error (so a run's errors are a poll apart, not a burst). Rejects with a transient
   * scaffold error. For tests and one-off use; the loop polls without waiting.
   */
  async tick(): Promise<boolean> {
    const { worked, drives } = await this.pollOnce();
    const results = await Promise.all(drives);
    await this.idle();
    return worked && results.every(Boolean);
  }

  /** One heartbeat. A miss is logged and never thrown; scaffold being unreachable is logged once for the outage (`reachability`). */
  async beat(): Promise<void> {
    const { api, config, log } = this.deps;
    try {
      await api.heartbeat(config.name);
      this.reachability.reached();
    } catch (e) {
      if (!this.reachability.failed(e)) log.error(`heartbeat failed: ${(e as Error).message}`);
    }
  }

  /** One poll as the loop makes it: an error is logged (scaffold being unreachable once for the outage) and answers false. */
  async pollLogged(): Promise<boolean> {
    try {
      const worked = await this.poll();
      this.reachability.reached();
      return worked;
    } catch (e) {
      if (!this.reachability.failed(e)) this.deps.log.error(`poll failed: ${(e as Error).message}`);
      return false;
    }
  }

  /** Resolves once no run is being driven. */
  async idle(): Promise<void> {
    while (this.slots.size) await Promise.allSettled([...this.slots.values()].map((s) => s.done));
  }

  private async pollOnce(): Promise<{ worked: boolean; drives: Promise<boolean>[] }> {
    const { api, config, log } = this.deps;
    const drives: Promise<boolean>[] = [];
    this.pausedNow();
    const all = await api.openRuns(config.name);
    // A run whose task was deleted can't be driven or parked (no task to comment on): end it.
    const open: RunDTO[] = [];
    for (const run of all) {
      if (run.task.ref) open.push(run);
      else if (!this.slots.has(run.id)) await this.endRun(run, "closed", "its task was deleted");
    }
    for (const run of open.filter((r) => r.status === "active")) {
      if (this.slots.has(run.id) || this.backedOff(run)) continue;
      if (this.stopped || this.pause.active || !this.free) break;
      drives.push(this.launch(run));
    }
    for (const run of open.filter((r) => r.status === "waiting")) {
      if (this.stopped) break;
      if (this.slots.has(run.id)) continue;
      // A failed poll (GitHub or git unreachable) changes nothing and is retried next time, so it
      // isn't counted; once the poll made the run active, its work is.
      const outcome = await this.waiting.poll(run).catch((e) => {
        if (isTransient(e)) throw e;
        log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: waiting poll failed: ${(e as Error).message}`);
        return "unchanged" as const;
      });
      // Its work waits for a free place; the poll itself (merged, closed) goes on while all are taken.
      // The pause is read again: a run driven meanwhile may have met the limit during this poll.
      if (typeof outcome === "object" && !this.pause.active && this.free && !this.backedOff(run)) drives.push(this.launch(run, outcome.work));
    }
    if (this.stopped || this.pause.active || !this.free) return { worked: drives.length > 0, drives };
    const busy = new Set(open.map((r) => r.task.id));
    // Every run building its task counts, driven now or waiting out a retry after a failed drive.
    const gate = new OverlapGate(this.pausing(), open.filter(isBuilding));
    const work = await api.work(config.name);
    let beside = 0;
    for (const space of work.spaces) {
      for (const task of space.tasks) {
        // A limit met by a run driven meanwhile stops the claims too, as the gate's decisions and claims take a while.
        if (this.stopped || this.pause.active || !this.free) return { worked: drives.length > 0, drives };
        if (busy.has(task.id) || (task.lease_owner && task.lease_owner !== this.actorId)) continue;
        if (this.taken > 0) {
          if (++beside > MAX_CANDIDATES_BESIDE) return { worked: drives.length > 0, drives };
          const verdict = await gate.check(await api.getTask(task.ref)).catch((e) => {
            if (isTransient(e)) throw e;
            return { start: false, reason: `the overlap check failed: ${(e as Error).message}`, asked: true };
          });
          if (!verdict.start) {
            log.info(`${task.ref} waits: ${verdict.reason}`);
            // Decision agents run one candidate per poll, so a poll stays short (waiting runs are polled first).
            if (verdict.asked) return { worked: drives.length > 0, drives };
            continue;
          }
        }
        if (this.pause.active) return { worked: drives.length > 0, drives };
        const claim = await api.claimTask(task.ref, config.leaseMinutes).catch((e) => {
          log.info(`${task.ref} not claimed: ${(e as Error).message}`);
          return null;
        });
        if (!claim?.claimed) continue;
        let run: RunDTO;
        try {
          run = await api.openRun(config.name, { task: task.ref });
        } catch (e) {
          // The claim moved the task to in progress, where work() no longer lists it: hand it back.
          log.error(`${task.ref}: run not opened, so the task goes back to ${task.status}: ${(e as Error).message}`);
          await api.releaseTask(task.ref, { status: task.status }).catch((re) => log.error(`${task.ref}: not released: ${(re as Error).message}`));
          throw e;
        }
        log.info(`${task.ref}: claimed; run ${run.attempt} opened (${space.runner_merges_prs ? "runner merges" : "person merges"})`);
        busy.add(task.id);
        gate.add(run);
        drives.push(this.launch(run));
      }
    }
    return { worked: drives.length > 0, drives };
  }

  /** The deps with agents that go through the pause: every agent the runner starts (stages, decisions, the overlap gate's) does. */
  private pausing(): RunnerDeps {
    return { ...this.deps, agents: new PausingAgents(this.deps.agents, this.pause) };
  }

  /** Whether the runner is paused for a usage limit, logging the pause once as it starts and once as it ends. */
  private pausedNow(): boolean {
    const until = this.pause.until;
    if (until && until !== this.pauseLogged) this.deps.log.info(`usage limit: ${this.pause.current?.message ?? "reached"}; claiming and driving nothing until ${until}`);
    else if (!until && this.pauseLogged) this.deps.log.info("usage limit reset; resuming");
    this.pauseLogged = until;
    return !!until;
  }

  /**
   * Runs one run's work outside its stages' own error handling: true when it went through. An error
   * other than a transient scaffold one (unreachable, 5xx) is counted and answers false, so the loop
   * sleeps before the next try; after MAX_RUN_ERRORS in a row the run is parked with it, or, when
   * parking fails too (its task gone), ended `failed` so it can't block the runner.
   */
  private async guard(run: RunDTO, work: () => Promise<boolean>): Promise<boolean> {
    try {
      // False: it didn't go through, but not for an error that counts (a waiting run's work failing).
      if (!(await work())) return false;
      this.errors.delete(run.id);
      this.retryAt.delete(run.id);
      return true;
    } catch (e) {
      // Usually an active run's drive: it keeps its place while it waits.
      this.retryLater(run, true);
      if (isTransient(e)) throw e;
      const n = (this.errors.get(run.id) ?? 0) + 1;
      this.errors.set(run.id, n);
      this.deps.log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: ${(e as Error).message} (${n} of ${MAX_RUN_ERRORS})`);
      if (n < MAX_RUN_ERRORS) return false;
      this.errors.delete(run.id);
      const reason = `the runner hit the same error ${MAX_RUN_ERRORS} times: ${(e as Error).message}`;
      try {
        const fresh = await this.deps.api.getRun(run.id);
        if (!fresh.open) return false;
        for (const s of fresh.stages.filter((st) => st.status === "running")) await this.deps.api.updateStage(fresh.id, s.id, { status: "failed", summary: "stopped by repeated errors" });
        await park(new RunContext(this.deps, await this.deps.api.getRun(run.id), await this.deps.api.getTask(run.task.id)), reason);
      } catch (pe) {
        if (isTransient(pe)) throw pe;
        this.deps.log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: not parked (${(pe as Error).message}); ending it`);
        await this.endRun(run, "failed", `${reason}; parking it failed too: ${(pe as Error).message}`);
      }
      return false;
    }
  }

  /** Ends a run directly, without its task (deleted, or parking failed); a failure is only logged, and the next poll tries again. */
  private async endRun(run: RunDTO, status: "closed" | "failed", reason: string): Promise<void> {
    await this.deps.api
      .updateRun(run.id, { status, reason: reason.slice(0, 300) })
      .then(() => this.deps.log.info(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: ended ${status}: ${reason}`))
      .catch((e) => {
        if (isTransient(e)) throw e;
        this.deps.log.error(`run ${run.attempt} of ${run.task.ref ?? run.task.id}: couldn't be ended: ${(e as Error).message}`);
      });
  }

  /** Wakes the loop if it rests (a place came free), or keeps it from resting after the current poll. */
  private wake() {
    this.woken = true;
    this.wakeUp?.();
  }

  /** Rests for `ms`, or less if woken or stopped. */
  private rest(ms: number): Promise<void> {
    if (this.woken || this.stopped) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.wakeUp = null;
        this.stopper.signal.removeEventListener("abort", done);
        resolve();
      };
      const t = setTimeout(done, ms);
      this.wakeUp = done;
      this.stopper.signal.addEventListener("abort", done, { once: true });
    });
  }

  /** Registers, beats and polls until stopped, then waits for the runs being driven to stop. Scaffold errors are logged and retried at the next poll. */
  async loop(): Promise<void> {
    const { config, log } = this.deps;
    for (;;) {
      try {
        await this.register();
        this.reachability.reached();
        break;
      } catch (e) {
        if (!this.reachability.failed(e)) log.error(`registering failed: ${(e as Error).message}`);
        await sleep(config.pollSeconds * 1000, this.stopper.signal);
        if (this.stopped) return;
      }
    }
    this.heartbeats();
    while (!this.stopped) {
      this.woken = false;
      const worked = await this.pollLogged();
      if (!worked) await this.rest(config.pollSeconds * 1000);
    }
    await this.idle();
    log.info("runner stopped");
  }
}
