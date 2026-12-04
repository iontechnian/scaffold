import type { DiagramOp } from "@scaffold/diagram-core";
import type { DiagramSaver } from "../env.js";
import * as S from "./editor-state.js";

/** How long the editor waits after the last edit before it sends the batched ops. */
export const SAVE_DELAY_MS = 700;
/** The longest wait between tries while saves fail for a reason that may pass (offline, a server error). */
export const MAX_RETRY_DELAY_MS = 30_000;
/** Conflicts in a row a save replays its ops through before it waits and tries again later. */
const MAX_CONFLICTS = 3;

/**
 * One editing session's saving (diagram.md §6, Saving), outside React so it can be tested with fake
 * timers: edits apply at once to the local document (`editor-state.ts`); their ops are sent together
 * after a short idle delay, against the version last confirmed. On CONFLICT the latest diagram is
 * read and the ops replayed on it; only ops that no longer apply leave a conflict to settle. A save
 * the server refuses for another reason (`saver.isRefused`) stops saving until the person tries
 * again or takes the latest; any other failure is tried again after a growing delay. `finish` sends
 * what is left and says whether everything is stored; `close` (the editor went away) sends it too and
 * tells `saver.onUnsaved` if that failed, so no edit is lost without a word.
 */
export class EditorSession {
  private state: S.EditorState;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  /** Failed tries in a row (not refusals), for the growing delay. */
  private failures = 0;
  private closed = false;
  /** Told of every new state (the hook's `setState`). */
  onChange: (state: S.EditorState) => void = () => {};

  constructor(
    initial: S.Stored,
    public saver: DiagramSaver,
  ) {
    this.state = S.initialState(initial);
  }

  get current(): S.EditorState {
    return this.state;
  }

  edit(ops: readonly DiagramOp[]): void {
    this.act((s) => S.edit(s, ops));
  }

  undo(): void {
    this.act(S.undo);
  }

  redo(): void {
    this.act(S.redo);
  }

  /** After a refused save: send the unsaved ops again now. */
  retry(): void {
    this.failures = 0;
    this.update(S.retry);
    if (S.dirty(this.state)) this.schedule(0);
  }

  /** Drops the local changes and takes the latest diagram (after a conflict or a refused save). */
  async discard(): Promise<void> {
    try {
      const fresh = await this.saver.load();
      this.clearTimer();
      this.failures = 0;
      this.update((s) => S.discard(s, fresh));
    } catch (e) {
      this.update((s) => ({ ...s, problem: this.saver.describeError(e) }));
    }
  }

  /** A newer version from the app's poll: the unsaved ops are rebased onto it (not while a save is out). */
  remote(latest: S.Stored): void {
    if (!this.running) this.update((s) => S.remote(s, latest));
  }

  /**
   * Sends whatever is waiting, now, and resolves to the stored diagram once every edit is saved, or
   * to null when something isn't (a conflict, a refusal, offline): the state's `problem` says why.
   */
  async finish(): Promise<S.Stored | null> {
    this.clearTimer();
    if (this.running) await this.running;
    if (S.dirty(this.state)) await this.flush();
    const s = this.state;
    return S.unsaved(s) || s.status !== "saved" ? null : s.server;
  }

  /** The editor opened (again: React's strict mode unmounts and mounts once more). */
  open(): void {
    this.closed = false;
  }

  /** The editor went away: what is waiting is sent at once, and a failure is reported, not dropped. */
  close(): void {
    this.closed = true;
    this.clearTimer();
    if (this.running) return; // its end reports
    if (S.dirty(this.state)) void this.flush();
    else this.reportUnsaved();
  }

  private act(f: (s: S.EditorState) => S.EditorState) {
    this.update(f);
    if (S.dirty(this.state) && !this.running) this.schedule(SAVE_DELAY_MS);
  }

  private update(f: (s: S.EditorState) => S.EditorState) {
    const next = f(this.state);
    if (next === this.state) return;
    this.state = next;
    this.onChange(next);
  }

  private schedule(delay: number) {
    this.clearTimer();
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private flush(): Promise<void> {
    this.timer = null;
    if (this.running) return this.running; // its end schedules what came in meanwhile
    this.running = this.send().finally(() => {
      this.running = null;
      if (this.closed) return this.closedAfterSend();
      if (S.dirty(this.state)) this.schedule(this.failures ? Math.min(SAVE_DELAY_MS * 2 ** this.failures, MAX_RETRY_DELAY_MS) : SAVE_DELAY_MS);
    });
    return this.running;
  }

  private closedAfterSend() {
    // Edits made while the last save was out go too, once; after a failure there is no one left to retry.
    if (S.dirty(this.state) && !this.failures) void this.flush();
    else this.reportUnsaved();
  }

  private async send(): Promise<void> {
    let conflicts = 0;
    while (S.dirty(this.state)) {
      this.update(S.startSave);
      const { inflight, server } = this.state;
      let error: unknown;
      try {
        const stored = await this.saver.save(inflight, server.version);
        this.failures = 0;
        this.update((s) => S.saved(s, stored));
        continue;
      } catch (e) {
        error = e;
      }
      if (this.saver.isConflict(error) && conflicts++ < MAX_CONFLICTS) {
        try {
          const fresh = await this.saver.load();
          this.update((s) => S.conflicted(s, fresh));
          continue;
        } catch (e) {
          error = e;
        }
      }
      const refused = !this.saver.isConflict(error) && (this.saver.isRefused?.(error) ?? false);
      if (!refused) this.failures++;
      this.update((s) => S.saveFailed(s, this.saver.describeError(error), refused));
      return;
    }
  }

  private reportUnsaved() {
    if (S.unsaved(this.state)) this.saver.onUnsaved?.(this.state.problem ?? "The last changes weren't saved.");
  }
}
