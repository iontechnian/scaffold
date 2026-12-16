// Runs a command and captures its output, the same way on Linux and in Git Bash on Windows.
import { spawnSync } from "node:child_process";

const WINDOWS = process.platform === "win32";

/**
 * Runs `cmd args` without a shell and returns { ok, status, stdout, stderr, out }. On Windows npm
 * and npx are .cmd files, which Node only starts through a shell; their arguments here are plain
 * words, so that is safe. git, gh and node are real executables everywhere.
 */
export function exec(cmd, args, { cwd, env, input } = {}) {
  const viaShell = WINDOWS && (cmd === "npm" || cmd === "npx");
  const r = spawnSync(viaShell ? `${cmd}.cmd` : cmd, args, {
    cwd,
    env: env ?? process.env,
    input,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    shell: viaShell,
    windowsHide: true,
  });
  if (r.error) return { ok: false, status: null, stdout: "", stderr: r.error.message, out: `${cmd}: ${r.error.message}` };
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  return { ok: r.status === 0, status: r.status, stdout, stderr, out: `${stdout}${stdout && stderr ? "\n" : ""}${stderr}` };
}

/** First line of a failed command's output, for a one-line reason. */
export const firstLine = (text) => text.trim().split(/\r?\n/).find((l) => l.trim()) ?? "";

/** The line of a failed build's output most likely to say why (a compiler error), or null. */
export function errorLine(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  return lines.find((l) => /error TS\d+/.test(l)) ?? lines.find((l) => /\berror\b/i.test(l) && !/^npm (error|ERR!)/.test(l)) ?? null;
}
