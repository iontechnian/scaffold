import type { RunDTO, RunStageKind, StartRunStageInput, UpdateRunStageInput } from "@scaffold/runner-core";
import type { Agents } from "../agents/agents.js";
import type { RunnerConfig } from "../config/runner-config.js";
import type { GitHub } from "../github/github.js";
import type { Log } from "../log.js";
import type { Repo } from "../repo/repo.js";
import type { ScaffoldApi } from "../scaffold/scaffold-api.js";
import type { TaskView } from "../scaffold/task-view.js";
import type { RunNotesStore } from "./run-notes.js";
import { fit } from "./stage-summaries.js";

/** The runner's collaborators, passed to every stage. */
export interface RunnerDeps {
  api: ScaffoldApi;
  gh: GitHub;
  repo: Repo;
  agents: Agents;
  notes: RunNotesStore;
  config: RunnerConfig;
  log: Log;
}

/** One stage being recorded on the run (RUN-4): started when created, ended once. */
export class StageRecord {
  constructor(
    private readonly api: ScaffoldApi,
    readonly runId: string,
    readonly id: string,
  ) {}

  update(input: UpdateRunStageInput) {
    return this.api.updateStage(this.runId, this.id, input.summary ? { ...input, summary: fit(input.summary) } : input);
  }

  end(status: "succeeded" | "failed" | "skipped", summary: string, extra: Omit<UpdateRunStageInput, "status" | "summary"> = {}) {
    return this.update({ ...extra, status, summary });
  }
}

/** A run being driven: its latest record, its task, and helpers its stages share. */
export class RunContext {
  constructor(
    readonly deps: RunnerDeps,
    readonly run: RunDTO,
    readonly task: TaskView,
  ) {}

  get ref() {
    return this.task.ref;
  }

  get worktree() {
    return this.deps.repo.worktree(this.task.ref);
  }

  /** "run 2 of WEB-12", for summaries and comments. */
  get label() {
    return `run ${this.run.attempt} of ${this.task.ref}`;
  }

  get notes() {
    return this.deps.notes.get(this.run.id);
  }

  note(patch: Parameters<RunNotesStore["set"]>[1]) {
    this.deps.notes.set(this.run.id, patch);
  }

  async startStage(stage: RunStageKind, input: Omit<StartRunStageInput, "stage"> = {}): Promise<StageRecord> {
    const s = await this.deps.api.startStage(this.run.id, { ...input, stage });
    // An earlier stage's failure detail would describe something else in a later park (RUN-29).
    if (this.notes.parkDetail !== undefined) this.note({ parkDetail: undefined });
    this.deps.log.info(`${this.label}: ${stage} started`);
    return new StageRecord(this.deps.api, this.run.id, s.id);
  }

  /** Ends a stage as failed and keeps the full reason for the parking comment. */
  async fail(stage: StageRecord, summary: string, detail?: string, extra: Omit<UpdateRunStageInput, "status" | "summary"> = {}) {
    this.note({ parkDetail: detail ?? summary });
    this.deps.log.info(`${this.label}: stage failed: ${fit(summary, 200)}`);
    await stage.end("failed", summary, extra);
  }
}
