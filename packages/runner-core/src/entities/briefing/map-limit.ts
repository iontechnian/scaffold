/**
 * `fn` over `items` with at most `limit` calls in flight, results in the items' order. A rejection
 * rejects the whole at once, but the other workers carry on: calls in flight finish and the items
 * left are still called, their results dropped. Pure apart from `fn`.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
