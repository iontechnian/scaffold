import { spawn } from "node:child_process";

/** A finished command: its exit code (null when killed) and its stdout and stderr interleaved as they came. */
export interface ExecResult {
  code: number | null;
  stdout: string;
  output: string;
  /** True when it was killed for running past `timeoutMs` (its output ends with a line saying so). */
  timedOut: boolean;
}

export interface ExecOptions {
  cwd?: string;
  input?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** After a timeout, how long before SIGKILL (default KILL_GRACE_MS; tests shorten it). */
  killGraceMs?: number;
}

/**
 * The environment for the runner's commands (git, gh, the task scripts and the tests they run): the
 * runner's own, without the Claude token, which only its agents get.
 */
export function commandEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out = { ...env };
  delete out.CLAUDE_CODE_OAUTH_TOKEN;
  return out;
}

/** How long a timed-out command gets after SIGTERM before its process group is killed and its pipes closed. */
export const KILL_GRACE_MS = 10_000;

const posix = process.platform !== "win32";
/** Process groups of the commands running now, killed if the runner exits under them. */
const running = new Set<number>();
process.once("exit", () => {
  for (const pid of running) killGroup(pid, "SIGKILL");
});

/** Signals a command's whole process group (npm, vitest workers and the like with it); on Windows only the command. */
function killGroup(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(posix ? -pid : pid, signal);
  } catch {
    // Gone already.
  }
}

/**
 * Runs a command without a shell; never throws for a non-zero exit (the caller branches on `code`).
 * The command leads its own process group, so a timeout stops everything it started: SIGTERM to the
 * group, then, after KILL_GRACE_MS, SIGKILL and its pipes closed, so a grandchild holding them can't
 * keep the runner waiting.
 */
export function exec(cmd: string, args: string[], opts: ExecOptions = {}): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? commandEnv(), stdio: ["pipe", "pipe", "pipe"], detached: posix });
    const pid = child.pid;
    if (pid) running.add(pid);
    let stdout = "";
    let output = "";
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
      output += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      output += d.toString();
    });
    let timedOut = false;
    let grace: NodeJS.Timeout | null = null;
    let settled = false;
    const settle = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (grace) clearTimeout(grace);
      if (pid) running.delete(pid);
      if (timedOut) output += `\n${cmd} timed out after ${Math.round(opts.timeoutMs! / 60_000)} min and was stopped`;
      resolve({ code: timedOut ? null : code, stdout, output, timedOut });
    };
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          if (pid) killGroup(pid, "SIGTERM");
          grace = setTimeout(() => {
            if (pid) killGroup(pid, "SIGKILL");
            child.stdout.destroy();
            child.stderr.destroy();
            settle(null);
          }, opts.killGraceMs ?? KILL_GRACE_MS);
        }, opts.timeoutMs)
      : null;
    child.on("error", (e) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (grace) clearTimeout(grace);
      if (pid) running.delete(pid);
      reject(e);
    });
    child.on("close", (code) => settle(code));
    child.stdin.on("error", () => {});
    child.stdin.end(opts.input ?? "");
  });
}

/** The last `n` lines of a command's output, for prompts and comments. */
export function lastLines(text: string, n = 60): string {
  const lines = text.trimEnd().split(/\r?\n/);
  return (lines.length > n ? [`... (${lines.length - n} earlier lines)`, ...lines.slice(-n)] : lines).join("\n");
}
