// Runs a command and captures its output, the same way on Linux and in Git Bash on Windows.
import { spawnSync } from "node:child_process";

/** A word a .cmd file may take through the shell unquoted. */
const PLAIN = /^[\w@.:/=+-]+$/;

/**
 * What to hand spawnSync for `cmd args`: { file, args, shell } (args null: the command line is the file). On Windows npm and npx are .cmd
 * files, which Node only starts through a shell; passing an args array with `shell: true` is
 * deprecated since Node 24 (DEP0190), so they go as one command line, which is safe only because
 * every argument here is a plain word (anything else throws). git, gh and node are real
 * executables everywhere and run without a shell.
 */
export function spawnPlan(cmd, args, platform = process.platform) {
  if (platform !== "win32" || (cmd !== "npm" && cmd !== "npx")) return { file: cmd, args, shell: false };
  const odd = args.find((a) => !PLAIN.test(a));
  if (odd !== undefined) throw new Error(`exec: ${cmd} argument ${JSON.stringify(odd)} isn't a plain word, which the Windows shell would need quoted`);
  return { file: [`${cmd}.cmd`, ...args].join(" "), args: null, shell: true };
}

/** Runs `cmd args` and returns { ok, status, stdout, stderr, out } (see spawnPlan for the shell). */
export function exec(cmd, args, { cwd, env, input } = {}) {
  const plan = spawnPlan(cmd, args);
  const options = { cwd, env: env ?? process.env, input, encoding: "utf8", maxBuffer: 1 << 28, shell: plan.shell, windowsHide: true };
  const r = plan.args ? spawnSync(plan.file, plan.args, options) : spawnSync(plan.file, options);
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
