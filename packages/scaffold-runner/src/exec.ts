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

/** Runs a command without a shell; never throws for a non-zero exit (the caller branches on `code`). */
export function exec(cmd: string, args: string[], opts: ExecOptions = {}): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? commandEnv(), stdio: ["pipe", "pipe", "pipe"] });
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
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill("SIGTERM");
        }, opts.timeoutMs)
      : null;
    child.on("error", (e) => {
      if (timer) clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) output += `\n${cmd} timed out after ${Math.round(opts.timeoutMs! / 60_000)} min and was stopped`;
      resolve({ code: timedOut ? null : code, stdout, output, timedOut });
    });
    child.stdin.end(opts.input ?? "");
  });
}

/** The last `n` lines of a command's output, for prompts and comments. */
export function lastLines(text: string, n = 60): string {
  const lines = text.trimEnd().split(/\r?\n/);
  return (lines.length > n ? [`... (${lines.length - n} earlier lines)`, ...lines.slice(-n)] : lines).join("\n");
}
