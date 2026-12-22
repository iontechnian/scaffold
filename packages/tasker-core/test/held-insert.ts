// PLAT-13: reproduces the read-then-insert race on a unique key deterministically. Another
// connection inserts the clashing row and holds its transaction open; the create under test then
// reads (the uncommitted row is invisible to it, so its check passes), and its own insert waits on
// that row's index entry. Once it is seen waiting, the other transaction commits, and the waiting
// insert fails with a unique violation: what two concurrent creates do.

/**
 * Runs `op` while `insert` (SQL with `$1`... params, into `table`) is held uncommitted on another
 * connection to `url`, and commits it once `op` waits on it (its insert into `table`). Returns how
 * `op` settled. Fails if `op` never waits, so a test can't pass without the race happening.
 */
export async function whileInsertHeld<T>(url: string, table: string, insert: string, params: unknown[], op: () => Promise<T>): Promise<PromiseSettledResult<T>> {
  const pg: any = await import("pg");
  const Client = pg.default?.Client ?? pg.Client;
  const holder = new Client({ connectionString: url });
  await holder.connect();
  try {
    await holder.query("begin");
    await holder.query(insert, params);
    const settled = op().then(
      (value): PromiseSettledResult<T> => ({ status: "fulfilled", value }),
      (reason): PromiseSettledResult<T> => ({ status: "rejected", reason }),
    );
    const waited = await waitForBlockedInsert(holder, settled);
    await holder.query("commit");
    if (!waited) throw new Error(`The operation never waited on the held insert into "${table}": ${JSON.stringify(await settled)}`);
    return await settled;
  } finally {
    await holder.query("rollback").catch(() => {});
    await holder.end();
  }
}

/** Polls until a backend waits on a lock held by `holder`; false if `settled` first or after 10 s. */
async function waitForBlockedInsert(holder: any, settled: Promise<unknown>): Promise<boolean> {
  let done = false;
  void settled.then(() => (done = true));
  const deadline = Date.now() + 10_000;
  while (!done && Date.now() < deadline) {
    // Any backend the held insert blocks: only `op` can be waiting on it. (pg_stat_activity's
    // `query` can still show the statement before the waiting insert, so it isn't matched on.)
    const { rows } = await holder.query(`select 1 from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))`);
    if (rows.length) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}
