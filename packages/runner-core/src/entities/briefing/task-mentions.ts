/**
 * What a task's text names (RUN-8, docs/suite/runner.md §5): decisions (`D76 (5)`, `D73 to D77`),
 * open questions (`Q10`), design notes and other markdown files (`docs/task-workflow.md`,
 * `runner.md §5`), other repo paths (`packages/x/src/y.ts`), task refs (`RUN-4`) and links
 * (`doc://arch/overview`, `https://...`). Pure: the briefing passes the names on, since the repo's
 * files are the runner's to read, not the server's. `CLAUDE.md` files are left out: they load on
 * their own (D72 (1)). Names are found by pattern, so a stray `D3` or `Q2` in prose can still show
 * up (chemistry, versions, quarters the patterns don't recognize); the agent reads them as hints.
 */
export interface TaskMentions {
  /** Decision ids in number order, each with the parts named (`D76 (5)` gives `{ id: "D76", parts: ["5"] }`). */
  decisions: { id: string; parts: string[] }[];
  /** Open question ids (`Q10`) in number order. */
  questions: string[];
  /** Markdown files as written, each with the sections named (`runner.md §5`). */
  docs: { path: string; sections: string[] }[];
  /** Other paths with a folder and an extension, as written. */
  paths: string[];
  /** Task refs (`KEY-N`) in order of appearance, without the task's own. */
  tasks: string[];
  /** URIs (`doc://`, `task://`, `https://`, ...) in order of appearance. */
  links: string[];
}

/** A `D73 to D77` range is expanded only up to this many decisions. */
const MAX_RANGE = 20;

const URI = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()[\]`'"]+/g;
const DECISION_RANGE = /\bD(\d{1,4})(?:\s+to\s+|\s*[-–]\s*)D(\d{1,4})\b/g;
// Not followed by `.` and a letter or digit, so "D3.js" isn't a decision.
const DECISION = /\bD(\d{1,4})\b(?!\.\w)(?:\s*\((\d+(?:\s*,\s*\d+)*)\))?/g;
// Not "Q3.js", and not a quarter: "due Q4", "by Q1", "Q4 2026", "Q2/27".
const QUESTION = /(?<!\b(?:[Dd]ue|[Bb]y|[Ii]n|[Uu]ntil|[Bb]efore|[Aa]fter|[Ff]rom|[Oo]f|[Ee]nd|[Ff]or)\s+)\bQ(\d{1,3})\b(?!\.\w|\s*['’/-]?\s*\d{2,4}\b)/g;
const DOC = /(?<![\w/.-])((?:[\w.-]+\/)*[\w.-]+\.md)\b(?:`?\s*§\s?(\d+(?:\.\d+)*))?/g;
const PATH = /(?<![\w/.:@-])((?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z][A-Za-z0-9]{0,5})\b/g;
const TASK_REF = /\b([A-Z][A-Z0-9]{0,9}-\d+)\b/g;

export function taskMentions(text: string, ownRef?: string): TaskMentions {
  const links: string[] = [];
  for (const m of text.matchAll(URI)) links.push(m[0].replace(/[.,;:]+$/, ""));
  // Paths and refs inside a URI are the URI's, not names of their own.
  const plain = text.replace(URI, " ");

  const decisions = new Map<number, Set<string>>();
  const addDecision = (n: number, parts: string[] = []) => {
    const set = decisions.get(n) ?? new Set<string>();
    for (const p of parts) set.add(p);
    decisions.set(n, set);
  };
  for (const m of plain.matchAll(DECISION_RANGE)) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (b > a && b - a < MAX_RANGE) for (let n = a; n <= b; n++) addDecision(n);
  }
  for (const m of plain.matchAll(DECISION)) addDecision(Number(m[1]), m[2] ? m[2].split(",").map((p) => p.trim()) : []);

  const questions = new Set<number>();
  for (const m of plain.matchAll(QUESTION)) questions.add(Number(m[1]));

  const docs = new Map<string, Set<string>>();
  for (const m of plain.matchAll(DOC)) {
    const path = m[1]!;
    if (/(^|\/)CLAUDE\.md$/.test(path)) continue;
    const set = docs.get(path) ?? new Set<string>();
    if (m[2]) set.add(`§${m[2]}`);
    docs.set(path, set);
  }

  const paths = new Set<string>();
  for (const m of plain.matchAll(PATH)) if (!m[1]!.endsWith(".md")) paths.add(m[1]!);

  const tasks = new Set<string>();
  for (const m of plain.matchAll(TASK_REF)) if (m[1] !== ownRef) tasks.add(m[1]!);
  for (const l of links) {
    const ref = /^task:\/\/([A-Z][A-Z0-9]*-\d+)$/i.exec(l)?.[1]?.toUpperCase();
    if (ref && ref !== ownRef) tasks.add(ref);
  }

  const byNumber = (a: [number, unknown], b: [number, unknown]) => a[0] - b[0];
  return {
    decisions: [...decisions].sort(byNumber).map(([n, parts]) => ({ id: `D${n}`, parts: [...parts].sort((x, y) => Number(x) - Number(y)) })),
    questions: [...questions].sort((a, b) => a - b).map((n) => `Q${n}`),
    docs: [...docs].map(([path, sections]) => ({ path, sections: [...sections] })),
    paths: [...paths],
    tasks: [...tasks],
    links: [...new Set(links)],
  };
}
