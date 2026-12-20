/**
 * @scaffold/scaffold-runner: the runner (docs/suite/runner.md §5). `main.ts` is the program; these
 * exports are for tests and for later runner work.
 */
export { Runner, MAX_RUN_ERRORS, MAX_CANDIDATES_BESIDE } from "./runner.js";
export { OverlapGate, overlapFiles, isBuilding, RUNS_ALONE_TAG, type OverlapVerdict } from "./run/overlap-gate.js";
export { RunPipeline } from "./run/pipeline.js";
export { WaitingRun, type WaitingOutcome } from "./run/waiting-run.js";
export { renewLease, stopForTask, taskMoved } from "./run/task-signal.js";
export { nextStep, retriesUsed, currentRound, type NextStep } from "./run/next-step.js";
export { RunContext, StageRecord, type RunnerDeps } from "./run/run-context.js";
export { FileRunNotes, MemoryRunNotes, type RunNotes, type RunNotesStore } from "./run/run-notes.js";
export { SUMMARY } from "./run/stage-summaries.js";
export { readRunnerConfig, baseOfMcpUrl, MAX_CONCURRENCY, MAX_BUDGET_USD, SANDBOX_SETTING_ENV, type RunnerConfig, type Effort } from "./config/runner-config.js";
export { applySandboxSettings, type AppliedSettings } from "./config/sandbox-settings.js";
export { readClaudeToken, DEFAULT_CLAUDE_TOKEN_FILE } from "./config/claude-token.js";
export { HttpScaffoldApi, ScaffoldApiError, type ScaffoldApi, type Fetch } from "./scaffold/scaffold-api.js";
export { Reachability, causeOf, formatDuration } from "./scaffold/reachability.js";
export { isTransient, isUnreachable } from "./scaffold/transient.js";
export type { TaskView } from "./scaffold/task-view.js";
export type { GitHub, PrStatus, ChecksResult } from "./github/github.js";
export { GhCli, checksOutcome } from "./github/gh-cli.js";
export type { Repo, ScriptResult, MainMerge, MergeState, ConflictCase } from "./repo/repo.js";
export { ScriptsRepo } from "./repo/scripts-repo.js";
export { SerialRepo } from "./repo/serial-repo.js";
export type { Agents, AgentRequest, AgentResult } from "./agents/agents.js";
export { SdkAgents } from "./agents/sdk-agents.js";
export { ScopedAgents } from "./agents/scoped-agents.js";
export { BudgetAgents } from "./agents/budget-agents.js";
export { readBudget, remainingUsd, budgetReached, budgetLine, BUDGET_STOP, type BudgetCheck } from "./run/budget.js";
export { sessionTotals, priorSessionUsage } from "./agents/session-usage.js";
export { buildPrompt, buildReply, BUILD_REPLY_SCHEMA } from "./prompts/build-prompt.js";
export { followUpPrompt, type FollowUpReason } from "./prompts/follow-up-prompt.js";
export { reviewPrompt } from "./prompts/review-prompt.js";
export { namedDocs } from "./prompts/named-docs.js";
export { reviewEffort } from "./review/review-effort.js";
export { reviewFindings, findingsComment, REVIEW_REPLY_SCHEMA, type Finding } from "./review/findings.js";
export { consoleLog, silentLog, type Log } from "./log.js";
export { decide, clip, DECISION_PROMPT_START, DECISION_TURNS, type DecisionCase, type Decision, type DecisionReply } from "./decisions/decide.js";
export { replySchema } from "./decisions/reply-schema.js";
export { mergeConflictCase, mergeConflictReply, MERGE_CONFLICT_SCHEMA } from "./decisions/merge-conflict.js";
export { reviewFindingCase, reviewFindingReply, REVIEW_FINDING_SCHEMA, type DisputedFinding } from "./decisions/review-finding.js";
export { oversizedTaskCase, oversizedTaskReply, OVERSIZED_TASK_SCHEMA, SPLIT_PAYLOAD_SCHEMA, type OversizedTrigger } from "./decisions/oversized-task.js";
export { failedRounds, stuckCase, stuckReply, STUCK_SCHEMA, type StuckNotes, type StuckTrigger } from "./decisions/stuck.js";
export { overlappingTasksCase, overlappingTasksReply, OVERLAPPING_TASKS_SCHEMA, decideOverlap, type OverlapSide } from "./decisions/overlapping-tasks.js";
export { conflictStage } from "./run/conflict-stage.js";
export { settleDisputed, settlementComment, settlementLine, type Settlement } from "./run/disputed-findings.js";
export { oversizedOrPark, releaseToTodo, splitTask } from "./run/oversized.js";
export { stuckOrPark } from "./run/stuck.js";
