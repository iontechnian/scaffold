/** One line of a diff: kept, removed from the old text or added in the new one; or a run of kept lines left out. */
export type DiffLine = { op: " " | "-" | "+"; text: string } | { op: "skip"; count: number };

/** Above this many cells the middle is shown as all removed then all added rather than diffed line by line. */
const MAX_CELLS = 4_000_000;

/**
 * A line diff of `a` to `b` (longest common subsequence, after trimming the lines both share at the
 * start and end, so an edit to a long page costs only its changed middle).
 */
export function diffLines(a: string, b: string): DiffLine[] {
  const x = a.split("\n");
  const y = b.split("\n");
  let pre = 0;
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let suf = 0;
  while (suf < x.length - pre && suf < y.length - pre && x[x.length - 1 - suf] === y[y.length - 1 - suf]) suf++;
  const xm = x.slice(pre, x.length - suf);
  const ym = y.slice(pre, y.length - suf);
  const same = (lines: string[]) => lines.map((text) => ({ op: " " as const, text }));
  return [...same(x.slice(0, pre)), ...middle(xm, ym), ...same(x.slice(x.length - suf))];
}

function middle(x: string[], y: string[]): DiffLine[] {
  const removed = x.map((text) => ({ op: "-" as const, text }));
  const added = y.map((text) => ({ op: "+" as const, text }));
  if (!x.length || !y.length || x.length * y.length > MAX_CELLS) return [...removed, ...added];
  // lcs[i][j]: the longest common subsequence of x[i..] and y[j..].
  const lcs = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) lcs[i]![j] = x[i] === y[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      out.push({ op: " ", text: x[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) out.push(removed[i++]!);
    else out.push(added[j++]!);
  }
  return [...out, ...removed.slice(i), ...added.slice(j)];
}

/** The diff with runs of kept lines more than `context` lines away from a change folded into one `skip`. */
export function withContext(diff: DiffLine[], context = 2): DiffLine[] {
  const changed = diff.map((d) => d.op === "-" || d.op === "+");
  const near = (i: number) => changed.slice(Math.max(0, i - context), i + context + 1).some(Boolean);
  const out: DiffLine[] = [];
  diff.forEach((d, i) => {
    if (d.op !== " " || near(i)) return void out.push(d);
    const last = out.at(-1);
    if (last?.op === "skip") last.count++;
    else out.push({ op: "skip", count: 1 });
  });
  return out;
}
