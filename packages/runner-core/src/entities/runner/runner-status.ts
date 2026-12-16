/**
 * How a runner is shown as online or offline (docs/suite/runner.md §7, decisions.md D77): from its
 * last heartbeat, which registering also sets. Runners beat every `RUNNER_HEARTBEAT_INTERVAL_MS`;
 * one silent for longer than `RUNNER_OFFLINE_AFTER_MS` (three beats) is offline.
 */
export const RUNNER_HEARTBEAT_INTERVAL_MS = 30_000;
export const RUNNER_OFFLINE_AFTER_MS = 90_000;

export type RunnerStatus = "online" | "offline";

/** Pure: `online` while the last heartbeat is at most `RUNNER_OFFLINE_AFTER_MS` before `now` (both ISO-8601). */
export function runnerStatus(lastHeartbeatAt: string, now: string): RunnerStatus {
  return Date.parse(now) - Date.parse(lastHeartbeatAt) <= RUNNER_OFFLINE_AFTER_MS ? "online" : "offline";
}
