// Story fixtures: runners, their runs with stages and decisions, and open questions (RUN-7).
import type { RunDTO, RunnerDTO, RunQuestionDTO, RunStageDTO, UsageDTO, UsageSummaryDTO } from "../../api";

/** An ISO time `seconds` ago, so "last heartbeat" and "opened" read the same whenever the story renders. */
export const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();

export function usage(patch: Partial<UsageDTO> = {}): UsageDTO {
  return { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0, ...patch };
}

export function runner(patch: Partial<RunnerDTO> = {}): RunnerDTO {
  const name = patch.name ?? "sandbox-1";
  return {
    id: `rnr_${name.replace(/-/g, "")}`,
    name,
    link: `runner://${name}`,
    version: "0.3.0",
    sandbox: "scaffold-sandbox",
    sandbox_version: 3,
    run_budget_usd: 7,
    task_budget_usd: 20,
    actor: "sandbox-bot",
    status: "online",
    last_heartbeat_at: ago(12),
    registered_at: ago(3 * 86400),
    updated_at: ago(12),
    spaces: [{ key: "WEB", name: "Website", archived: false }],
    ...patch,
  };
}

export const offlineRunner = runner({ name: "sandbox-2", status: "offline", last_heartbeat_at: ago(5400), sandbox: null, sandbox_version: null, run_budget_usd: null, task_budget_usd: null, version: "0.2.1", spaces: [] });

export function stage(patch: Partial<RunStageDTO> & Pick<RunStageDTO, "seq" | "stage">): RunStageDTO {
  return { id: `rst_${patch.seq}${patch.stage}`, run_id: "run_1", status: "succeeded", session_id: null, model: null, summary: null, usage: usage(), started_at: ago(3600), updated_at: ago(3000), ended_at: ago(3000), ...patch };
}

export function run(patch: Partial<RunDTO> = {}): RunDTO {
  const status = patch.status ?? "active";
  const open = status === "active" || status === "waiting";
  return {
    id: "run_1",
    task: { id: "tsk_web2", ref: "WEB-2", title: "Sign-in with magic link", link: "task://WEB-2" },
    runner: { id: "rnr_sandbox1", name: "sandbox-1", link: "runner://sandbox-1" },
    attempt: 1,
    status,
    open,
    pr: null,
    build_session_id: null,
    opened_by: "sandbox-bot",
    opened_at: ago(3600),
    updated_at: ago(240),
    ended_at: open ? null : ago(60),
    usage: usage(),
    stages: [],
    decisions: [],
    ...patch,
  };
}

const build = stage({ seq: 2, stage: "build", session_id: "0d6f3c1e-7a2b-4c55-9e1d-3f0a8b7c6d5e", model: "claude-opus-4-5", summary: "Pushed WEB-2-sign-in-with-magic-link: token endpoint, email template and form.", usage: usage({ input_tokens: 182_000, output_tokens: 24_500, cache_read_tokens: 1_204_000, cost_usd: 3.87 }) });

/** A run in its check stage, building done. */
export const activeRun = run({
  build_session_id: build.session_id,
  pr: "https://github.com/acme/web/pull/42",
  usage: build.usage,
  stages: [stage({ seq: 1, stage: "prepare" }), build, stage({ seq: 3, stage: "check", status: "running", ended_at: null, started_at: ago(240) })],
});

/** A run whose PR waits for the person (D75), after a review and a follow-up. */
export const waitingRun = run({
  id: "run_2",
  task: { id: "tsk_web5", ref: "WEB-5", title: "Rate-limit the sign-in form", link: "task://WEB-5" },
  attempt: 2,
  status: "waiting",
  pr: "https://github.com/acme/web/pull/45",
  build_session_id: "8a1b2c3d-0000-4000-8000-000000000045",
  usage: usage({ input_tokens: 240_000, output_tokens: 31_000, cache_read_tokens: 2_100_000, cache_write_tokens: 52_000, cost_usd: 6.12 }),
  stages: [
    stage({ seq: 1, stage: "prepare" }),
    stage({ seq: 2, stage: "build", model: "claude-opus-4-5", session_id: "8a1b2c3d-0000-4000-8000-000000000045", usage: usage({ input_tokens: 200_000, output_tokens: 28_000, cost_usd: 4.9 }) }),
    stage({ seq: 3, stage: "check" }),
    stage({ seq: 4, stage: "review", status: "failed", model: "claude-sonnet-4-5", summary: "2 findings: the limit resets on restart; no test for the lockout.", usage: usage({ input_tokens: 40_000, output_tokens: 3_000, cost_usd: 0.61 }) }),
    stage({ seq: 5, stage: "follow-up", model: "claude-opus-4-5", session_id: "8a1b2c3d-0000-4000-8000-000000000045", summary: "Fixed both findings." }),
    stage({ seq: 6, stage: "check" }),
    stage({ seq: 7, stage: "hand-off", summary: "Handed to the person; task in review." }),
  ],
  decisions: [{ id: "rdc_1", run_id: "run_2", point: "review_finding", decision: "defer", reason: "Per-IP limits are a separate task.", payload: { title: "Per-IP sign-in limits" }, session_id: null, model: "claude-haiku-4-5", usage: usage({ input_tokens: 3_000, cost_usd: 0.01 }), created_at: ago(1800) }],
});

/** A first attempt that failed its checks and was parked. */
export const parkedRun = run({
  id: "run_3",
  task: { id: "tsk_web7", ref: "WEB-7", title: "Remember me for 30 days", link: "task://WEB-7" },
  status: "parked",
  usage: usage({ input_tokens: 90_000, output_tokens: 8_000, cost_usd: 1.4 }),
  stages: [stage({ seq: 1, stage: "prepare" }), stage({ seq: 2, stage: "build", status: "failed", model: "claude-opus-4-5", summary: "The session store has no expiry; the task needs a decision on where it lives." })],
});

export function question(patch: Partial<RunQuestionDTO> = {}): RunQuestionDTO {
  return {
    run: parkedRun,
    task: { ref: "WEB-7", title: "Remember me for 30 days", status: "In Review", status_category: "review" },
    question: { author: "sandbox-bot", body: "Sessions live in memory today. Should *remember me* move them to the **database**, or use a signed cookie?", created_at: ago(1500) },
    ...patch,
  };
}

/** Usage against budgets (RUN-12): sandbox-1 ($7 per run, $20 per task): the active run well inside both, the waiting one near its run budget and past its task's; sandbox-2 without budgets. */
export function usageSummary(patch: Partial<UsageSummaryDTO> = {}): UsageSummaryDTO {
  return {
    at: ago(0),
    windows: [
      { key: "5h", hours: 5, since: ago(5 * 3600) },
      { key: "7d", hours: 168, since: ago(168 * 3600) },
    ],
    runners: [
      {
        runner: { id: "rnr_sandbox1", name: "sandbox-1", link: "runner://sandbox-1" },
        run_budget_usd: 7,
        task_budget_usd: 20,
        usage: { "5h": usage({ input_tokens: 42_000, output_tokens: 9_000, cache_read_tokens: 1_800_000, cost_usd: 6.4 }), "7d": usage({ input_tokens: 310_000, output_tokens: 70_000, cache_read_tokens: 14_000_000, cost_usd: 48.75 }) },
        open_runs: [
          { run: activeRun.id, task_id: activeRun.task.id, run_usd: activeRun.usage.cost_usd, task_usd: 9.1 },
          { run: waitingRun.id, task_id: waitingRun.task.id, run_usd: waitingRun.usage.cost_usd, task_usd: 21.4 },
        ],
      },
      {
        runner: { id: "rnr_sandbox2", name: "sandbox-2", link: "runner://sandbox-2" },
        run_budget_usd: null,
        task_budget_usd: null,
        usage: { "5h": usage(), "7d": usage({ input_tokens: 20_000, cost_usd: 3.1 }) },
        open_runs: [],
      },
    ],
    total: { "5h": usage({ input_tokens: 42_000, output_tokens: 9_000, cache_read_tokens: 1_800_000, cost_usd: 6.4 }), "7d": usage({ input_tokens: 330_000, output_tokens: 70_000, cache_read_tokens: 14_000_000, cost_usd: 51.85 }) },
    ...patch,
  };
}
