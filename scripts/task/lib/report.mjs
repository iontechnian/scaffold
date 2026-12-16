// How the task scripts report: one line per step on stdout, and a failure ends with the error
// output, then one line `<script>: <reason>` on stderr and an exit code the runner can branch on.
// Writes are synchronous so the lines keep their order when stdout and stderr share a pipe, and
// nothing is lost to process.exit.
import { writeSync } from "node:fs";

/** 0 done; 1 a step failed (build, tests, push); 2 wrong arguments; 3 stopped: the task's state needs a person or another kind of build. */
export const EXIT = { ok: 0, failed: 1, usage: 2, stop: 3 };

export class ScriptExit extends Error {
  constructor(code, reason, detail) {
    super(reason);
    this.code = code;
    this.reason = reason;
    this.detail = detail;
  }
}

export const fail = (reason, detail) => new ScriptExit(EXIT.failed, reason, detail);
export const stop = (reason) => new ScriptExit(EXIT.stop, reason);
export const usage = (reason) => new ScriptExit(EXIT.usage, reason);

export const out = (line) => writeSync(1, `${line}\n`);
const err = (text) => writeSync(2, text.endsWith("\n") ? text : `${text}\n`);

export const seconds = (since) => `${Math.round((Date.now() - since) / 1000)}s`;

/** A finished step: `ok    build (41s)`. */
export const ok = (label, note) => out(`ok    ${label}${note ? ` (${note})` : ""}`);
/** A failed step's line; its output follows on stderr. */
export const failed = (label, note) => out(`FAIL  ${label}${note ? ` (${note})` : ""}`);

/** The last `n` non-empty-trailing lines of a command's output. */
export function tail(text, n = 40) {
  const lines = text.trimEnd().split(/\r?\n/);
  return (lines.length > n ? [`... (${lines.length - n} earlier lines)`, ...lines.slice(-n)] : lines).join("\n");
}

/** Runs a script body and turns a ScriptExit (or a crash) into its output and exit code. */
export async function main(name, body) {
  try {
    await body();
    process.exitCode = EXIT.ok;
  } catch (e) {
    if (e instanceof ScriptExit) {
      if (e.detail) err(e.detail.trimEnd());
      err(`${name}: ${e.reason}`);
      process.exit(e.code);
    }
    err(String(e?.stack ?? e));
    err(`${name}: crashed: ${String(e?.message ?? e).split("\n")[0]}`);
    process.exit(EXIT.failed);
  }
}
