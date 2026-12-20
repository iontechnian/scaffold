import type { Log } from "../log.js";
import { isUnreachable } from "./transient.js";

/**
 * Whether scaffold answers, shared by the heartbeat, the poll loop and the registration (RUN-21), so
 * an outage is reported once rather than on every call: the first call that can't reach scaffold
 * (`isUnreachable`: `fetch`'s `TypeError`) logs one "unreachable" line with the cause, further ones
 * log nothing, and the next call that goes through logs one "reachable again" line with how long it
 * was down. Every other error is left to the caller to log as before.
 */
export class Reachability {
  /** When the outage began (`now()`), or null while scaffold answers. */
  private downSince: number | null = null;

  constructor(
    private readonly log: Log,
    private readonly url: string,
    private readonly now: () => number = Date.now,
  ) {}

  get down(): boolean {
    return this.downSince !== null;
  }

  /** A call to scaffold went through: logs the recovery when scaffold was unreachable. */
  reached(): void {
    if (this.downSince === null) return;
    const ms = this.now() - this.downSince;
    this.downSince = null;
    this.log.info(`scaffold reachable again after ${formatDuration(ms)}`);
  }

  /**
   * A call to scaffold failed: true when the error means scaffold couldn't be reached (logged the
   * first time only), false for any other error, which the caller logs itself.
   */
  failed(e: unknown): boolean {
    if (!isUnreachable(e)) return false;
    if (this.downSince === null) {
      this.downSince = this.now();
      this.log.error(`scaffold unreachable at ${this.url} (${causeOf(e)}); retrying every poll`);
    }
    return true;
  }
}

/** The reason behind a failed `fetch`: its `cause`'s `code` (e.g. ECONNREFUSED), else the cause's message, else the error's. */
export function causeOf(e: unknown): string {
  const cause = (e as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const { code, message } = cause as { code?: unknown; message?: unknown };
    if (typeof code === "string" && code) return code;
    if (typeof message === "string" && message) return message;
  } else if (typeof cause === "string" && cause) return cause;
  return (e as Error).message;
}

/** "45s", "3m 05s", "1h 02m". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
