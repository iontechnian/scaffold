import type {
  BriefingDTO,
  OpenRunInput,
  RecordRunDecisionInput,
  RunDecisionDTO,
  RegisterRunnerInput,
  RunDTO,
  RunStageDTO,
  RunnerDTO,
  RunnerWorkDTO,
  SandboxDTO,
  StartRunStageInput,
  UpdateRunInput,
  UpdateRunStageInput,
} from "@scaffold/runner-core";
import type { ClaimView, CreatedTasksView, EvidenceView, NewTaskInput, ProcessSettingsView, TaskView } from "./task-view.js";

/** What the runner asks of scaffold, over HTTP with its own token (decisions.md D70: outward only). */
export interface ScaffoldApi {
  register(input: RegisterRunnerInput): Promise<RunnerDTO>;
  /** A stored sandbox definition, with its `version` and `runner_settings` (RUN-9, D83; read with the runner's own token). */
  sandbox(name: string): Promise<SandboxDTO>;
  heartbeat(runner: string): Promise<unknown>;
  work(runner: string, limit?: number): Promise<RunnerWorkDTO>;
  openRuns(runner: string): Promise<RunDTO[]>;
  getRun(run: string): Promise<RunDTO>;
  /** A task's runs, by attempt (`GET /api/runs?task=`), for its spend against the budget per task (RUN-12). */
  taskRuns(task: string): Promise<RunDTO[]>;
  openRun(runner: string, input: OpenRunInput): Promise<RunDTO>;
  updateRun(run: string, input: UpdateRunInput): Promise<RunDTO>;
  startStage(run: string, input: StartRunStageInput): Promise<RunStageDTO>;
  updateStage(run: string, stage: string, input: UpdateRunStageInput): Promise<RunStageDTO>;
  /** Records a decision agent's reply on an open run (runner.md §6, D78 (5)). */
  recordDecision(run: string, input: RecordRunDecisionInput): Promise<RunDecisionDTO>;
  getTask(ref: string): Promise<TaskView>;
  claimTask(ref: string, leaseMinutes: number): Promise<ClaimView>;
  releaseTask(ref: string, input?: { status?: string; comment?: string }): Promise<unknown>;
  updateTask(ref: string, input: { status?: string; comment?: string; comment_kind?: "comment" | "progress" | "question" | "decision" | "result"; metadata?: Record<string, unknown> }): Promise<unknown>;
  /** Creates tasks: subtasks of `parent`, or in `space` and `list` (a decision's `split` and `defer`). */
  createTasks(input: { parent?: string; space?: string; list?: string; tasks: NewTaskInput[] }): Promise<CreatedTasksView>;
  /** Open tasks of a space whose title or description contains `text`. */
  findTasks(space: string, text: string): Promise<{ ref: string; title: string }[]>;
  /** Ticks checklist items (`POST /api/tasks/:ref/checklist`), by id, exact text or index. */
  editChecklist(ref: string, input: { check: (string | number)[] }): Promise<unknown>;
  addComment(ref: string, body: string, kind: "comment" | "progress" | "question" | "decision" | "result"): Promise<unknown>;
  briefing(ref: string, comments?: number): Promise<BriefingDTO>;
  processSettings(space: string): Promise<ProcessSettingsView>;
  evidence(ref: string): Promise<EvidenceView[]>;
}

/** A failed scaffold request: the server's error code and hint when it sent them. */
export class ScaffoldApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "ScaffoldApiError";
  }
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

const enc = encodeURIComponent;

/** `ScaffoldApi` over scaffold's HTTP API. `fetch` is injectable so tests drive the real routes in memory. */
export class HttpScaffoldApi implements ScaffoldApi {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly fetchFn: Fetch = (url, init) => fetch(url, init),
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON (a proxy's error page): reported below by status.
    }
    if (!res.ok) {
      // ScaffoldError.toJSON(): { error: code, message, hint }; validation errors have the same keys.
      const code = typeof json?.error === "string" ? json.error : `HTTP_${res.status}`;
      const message = typeof json?.message === "string" ? json.message : text.slice(0, 200);
      const hint = typeof json?.hint === "string" ? json.hint : undefined;
      throw new ScaffoldApiError(res.status, code, `${method} ${path}: ${res.status} ${code}: ${message}`, hint);
    }
    return json as T;
  }

  register = (input: Parameters<ScaffoldApi["register"]>[0]) => this.call<RunnerDTO>("POST", "/api/runners", input);
  sandbox = (name: string) => this.call<SandboxDTO>("GET", `/api/sandboxes/${enc(name)}`);
  heartbeat = (runner: string) => this.call<unknown>("POST", `/api/runners/${enc(runner)}/heartbeat`);
  work = (runner: string, limit?: number) => this.call<RunnerWorkDTO>("GET", `/api/runners/${enc(runner)}/work${limit ? `?limit=${limit}` : ""}`);
  openRuns = (runner: string) => this.call<RunDTO[]>("GET", `/api/runners/${enc(runner)}/runs`);
  getRun = (run: string) => this.call<RunDTO>("GET", `/api/runs/${enc(run)}`);
  taskRuns = (task: string) => this.call<RunDTO[]>("GET", `/api/runs?task=${enc(task)}`);
  openRun = (runner: string, input: OpenRunInput) => this.call<RunDTO>("POST", `/api/runners/${enc(runner)}/runs`, input);
  updateRun = (run: string, input: UpdateRunInput) => this.call<RunDTO>("PATCH", `/api/runs/${enc(run)}`, input);
  startStage = (run: string, input: StartRunStageInput) => this.call<RunStageDTO>("POST", `/api/runs/${enc(run)}/stages`, input);
  updateStage = (run: string, stage: string, input: UpdateRunStageInput) => this.call<RunStageDTO>("PATCH", `/api/runs/${enc(run)}/stages/${enc(stage)}`, input);
  recordDecision = (run: string, input: RecordRunDecisionInput) => this.call<RunDecisionDTO>("POST", `/api/runs/${enc(run)}/decisions`, input);
  getTask = (ref: string) => this.call<TaskView>("GET", `/api/tasks/${enc(ref)}`);
  claimTask = (ref: string, leaseMinutes: number) => this.call<ClaimView>("POST", `/api/tasks/${enc(ref)}/claim`, { lease_minutes: leaseMinutes });
  releaseTask = (ref: string, input: { status?: string; comment?: string } = {}) => this.call<unknown>("POST", `/api/tasks/${enc(ref)}/release`, input);
  updateTask = (ref: string, input: Parameters<ScaffoldApi["updateTask"]>[1]) => this.call<unknown>("PATCH", `/api/tasks/${enc(ref)}`, input);
  createTasks = (input: Parameters<ScaffoldApi["createTasks"]>[0]) => this.call<CreatedTasksView>("POST", "/api/tasks", { ...input, detail: "compact" });
  findTasks = async (space: string, text: string) =>
    (await this.call<{ tasks: { ref: string; title: string }[] }>("POST", "/api/tasks/query", { space, text, limit: 200 })).tasks;
  editChecklist = (ref: string, input: { check: (string | number)[] }) => this.call<unknown>("POST", `/api/tasks/${enc(ref)}/checklist`, input);
  addComment = (ref: string, body: string, kind: Parameters<ScaffoldApi["addComment"]>[2]) => this.call<unknown>("POST", `/api/tasks/${enc(ref)}/comments`, { body, kind });
  briefing = (ref: string, comments = 10) => this.call<BriefingDTO>("GET", `/api/briefings/${enc(ref)}?comments=${comments}`);
  processSettings = (space: string) => this.call<ProcessSettingsView>("GET", `/api/spaces/${enc(space)}/process`);
  evidence = (ref: string) => this.call<EvidenceView[]>("GET", `/api/tasks/${enc(ref)}/evidence`);
}
