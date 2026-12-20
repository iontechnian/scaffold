import type { AgentRequest, AgentResult, Agents } from "./agents.js";

/**
 * One run's agents (RUN-19): the runner drives several runs at once, and a person moving one run's
 * task stops only that run's agent. `abort()` stops the agents this scope started and lets later
 * ones run (the stage is left to resume, and the pipeline's next step sees the move); the runner's
 * shutdown stops every agent through the shared `Agents`.
 */
export class ScopedAgents implements Agents {
  private stopper = new AbortController();

  constructor(private readonly inner: Agents) {}

  run(req: AgentRequest): Promise<AgentResult> {
    const own = this.stopper.signal;
    return this.inner.run({ ...req, signal: req.signal ? AbortSignal.any([req.signal, own]) : own });
  }

  abort() {
    this.stopper.abort();
    this.stopper = new AbortController();
  }

  sessionUsage(sessionId: string, since: string) {
    return this.inner.sessionUsage(sessionId, since);
  }
}
