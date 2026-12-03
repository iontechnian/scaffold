import { inOrder, moveById, sameOrder } from "./attachment-order";

/** Sends a subject's whole order (`PUT /api/attachments/order`). */
export type SendOrder = (order: string[]) => Promise<unknown>;
/** Reads the subject's attachment ids as the server has them now, first to last. */
export type FetchOrder = () => Promise<string[]>;

/** How a move ended: saved, nothing to save, or replaced by a newer move before it settled. */
export type MoveResult = "saved" | "unchanged" | "superseded";

/** The server refuses an order that doesn't list every current attachment with this code. */
const isStaleSet = (e: unknown) => (e as { code?: string } | null)?.code === "VALIDATION";

/**
 * The order shown for a task's attachments while reorders are saved (decisions.md D43 (5)), kept
 * outside React so it can be tested. A move shows at once (`ids`) and stays shown until its own
 * request settles: rereads of the task meanwhile don't put the old order back. Each move gets a
 * sequence number, and a request a newer move replaced is ignored whatever its outcome, so a stale
 * failure can't undo a newer success. Requests go one at a time, so an older order can't reach the
 * server after a newer one, and one replaced while it waited isn't sent.
 *
 * The server needs every current attachment in the order. When it refuses because an agent attached
 * or detached one meanwhile, the same move (by id) is applied to a fresh read and sent again; only
 * a failure of that, or any other failure, puts the server's order back and is reported.
 */
export class AttachmentReorder {
  private seq = 0;
  private pending = false;
  private optimistic: string[] | null = null;
  /** The request being sent; the next waits for it, so the server gets the orders in the order they were made. */
  private turn: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();

  constructor(
    private readonly send: SendOrder,
    private readonly fetch: FetchOrder,
  ) {}

  /** The order shown over the server's, or null for the server's own. */
  get ids(): string[] | null {
    return this.optimistic;
  }

  /** `list` as it should be shown. */
  shown<T extends { id: string }>(list: readonly T[]): T[] {
    return inOrder(list, this.optimistic);
  }

  /** A fresh read of the task arrived: its order replaces the one shown, unless a move is still being saved. */
  reread(): void {
    if (!this.pending && this.optimistic) this.set(null);
  }

  /**
   * Moves `id` to `target`'s place in `current` (the ids as shown). Resolves with how it ended;
   * rejects with the error when the latest move failed, after putting the server's order back.
   */
  async move(current: readonly string[], id: string, target: string): Promise<MoveResult> {
    const ids = moveById(current, id, target);
    if (sameOrder(ids, current)) return "unchanged";
    const seq = ++this.seq;
    const latest = () => seq === this.seq;
    this.pending = true;
    this.set(ids);
    try {
      try {
        await this.inTurn(() => (latest() ? this.send(ids) : undefined));
      } catch (e) {
        if (!latest() || !isStaleSet(e)) throw e;
        const fresh = await this.fetch();
        if (!latest()) return "superseded";
        const retry = moveById(fresh, id, target);
        this.set(retry);
        if (!sameOrder(retry, fresh)) await this.inTurn(() => (latest() ? this.send(retry) : undefined));
      }
    } catch (e) {
      if (!latest()) return "superseded";
      this.pending = false;
      this.set(null);
      throw e;
    }
    if (!latest()) return "superseded";
    // Kept shown until the reread this save triggers arrives (`reread`), so rows don't jump back meanwhile.
    this.pending = false;
    return "saved";
  }

  /** For useSyncExternalStore: calls `listener` when the order shown changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Runs `request` after the one before it settled (a move replaced while it waited sends nothing). */
  private inTurn(request: () => Promise<unknown> | undefined): Promise<unknown> {
    const run = this.turn.then(request);
    this.turn = run.catch(() => undefined);
    return run;
  }

  private set(ids: string[] | null) {
    this.optimistic = ids;
    for (const l of this.listeners) l();
  }
}
