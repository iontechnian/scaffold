/**
 * How long App waits before asking `GET /api/session` again after the `attempt`-th failure that wasn't a
 * 401 (PLAT-17 review): 2 s, doubling, at most 30 s, so Sign out and Change password appear once the
 * server answers again without hammering it while it is down.
 */
export const sessionRetryDelay = (attempt: number): number => Math.min(30_000, 2_000 * 2 ** Math.max(0, attempt - 1));
