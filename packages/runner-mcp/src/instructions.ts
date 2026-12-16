/**
 * The runner module's section of the server instructions, read after GitHub's (docs/suite/runner.md
 * §7). One document, edited as a whole.
 */
export const RUNNER_INSTRUCTIONS = `Runs: a runner (a program in a sandbox) builds released tasks, the ready To Do tasks of the spaces assigned to it, and records each attempt at a task as a run, with its stages (prepare, build, check, review, follow-up, hand-off), usage and decisions. list_runs shows a task's runs, e.g. to see why a runner parked it or how far its last attempt got. Runs are written only by the runners themselves; their changes also show in the task's activity.`;
