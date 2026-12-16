/**
 * The design notes and decisions a task description names (decisions.md D76 (5): the build prompt
 * names them; the agent reads them from the repo). Decisions like `D72` or `D76 (3)`, questions
 * like `Q10`, and markdown paths like `docs/suite/runner.md` or `runner.md §5`; `CLAUDE.md` files
 * load on their own, so they are left out. In the order they first appear.
 */
export function namedDocs(description: string): string[] {
  const found = new Set<string>();
  for (const m of description.matchAll(/\b[DQ]\d{1,3}\b|(?<![\w/.-])(?:[\w.-]+\/)*[\w.-]+\.md\b/g)) {
    if (!/(^|\/)CLAUDE\.md$/.test(m[0])) found.add(m[0]);
  }
  return [...found];
}
