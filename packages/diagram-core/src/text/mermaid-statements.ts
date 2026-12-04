import { inlineLinkEnd } from "./mermaid-links.js";

/** One Mermaid statement and the line it is on (1-based), for errors that name the line. */
export interface MermaidStatement {
  line: number;
  text: string;
}

/**
 * Splits Mermaid text into statements: one per line, or several on a line separated by ";"
 * (outside quotes, brackets, `|edge labels|` and inline `-- edge labels -->`). Blank lines and `%%` comments (directives such
 * as `%%{init: ...}%%` included) are left out; the text of each statement is trimmed.
 */
export function mermaidStatements(text: string): MermaidStatement[] {
  const out: MermaidStatement[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) return;
    for (const part of splitOnSemicolons(line)) {
      const t = part.trim();
      if (t) out.push({ line: i + 1, text: t });
    }
  });
  return out;
}

const OPENERS: Record<string, string> = { "[": "]", "(": ")", "{": "}" };

function splitOnSemicolons(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let piped = false;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (c === "|" && depth === 0) piped = !piped;
    else if (piped) continue;
    else if (c in OPENERS) depth++;
    else if (depth > 0 && Object.values(OPENERS).includes(c)) depth--;
    else if (depth === 0 && "-=<".includes(c)) {
      // An inline label (`-- uses #quot;x#quot; -->`) may hold ";": skip to the end of its link.
      const end = inlineLinkEnd(line, i);
      if (end !== null) i = end - 1;
    } else if (c === ";" && depth === 0) {
      parts.push(line.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(line.slice(start));
  return parts;
}
