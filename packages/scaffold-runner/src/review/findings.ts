/** One review finding, as the review agent answers it (runner.md §5: findings as JSON, posted on the PR). */
export interface Finding {
  title: string;
  severity: "high" | "medium" | "low";
  file?: string;
  line?: number;
  detail: string;
}

/** The review agent's answer (structured output). */
export const REVIEW_REPLY_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      description: "Problems to fix before merging; empty when the PR is ready.",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "The problem in a line." },
          severity: { type: "string", enum: ["high", "medium", "low"] },
          file: { type: "string", description: "Repo-relative path." },
          line: { type: "integer" },
          detail: { type: "string", description: "What is wrong, why it matters and how to fix it." },
        },
        required: ["title", "severity", "detail"],
      },
    },
  },
  required: ["findings"],
} as const;

/** Reads the review agent's answer; null when it is malformed (the review then failed). */
export function reviewFindings(structured: unknown): Finding[] | null {
  const r = structured as { findings?: unknown } | null;
  if (!r || !Array.isArray(r.findings)) return null;
  return r.findings
    .filter((f): f is Finding => !!f && typeof f.title === "string" && typeof f.detail === "string")
    .map((f) => ({ title: f.title, severity: ["high", "medium", "low"].includes(f.severity) ? f.severity : "medium", detail: f.detail, ...(f.file ? { file: f.file } : {}), ...(Number.isInteger(f.line) ? { line: f.line } : {}) }));
}

/** The PR comment that posts a review's findings, readable with the JSON underneath for the follow-up. */
export function findingsComment(findings: Finding[], effort: string, label: string): string {
  if (!findings.length) return `**Runner review** (${effort}, ${label}): no findings.`;
  const items = findings.map((f, i) => `${i + 1}. **${f.title}** (${f.severity}${f.file ? `, \`${f.file}${f.line ? `:${f.line}` : ""}\`` : ""})\n   ${f.detail.replace(/\n/g, "\n   ")}`);
  return [
    `**Runner review** (${effort}, ${label}): ${findings.length} finding${findings.length === 1 ? "" : "s"}. The build agent follows up on them.`,
    "",
    ...items,
    "",
    "<details><summary>JSON</summary>",
    "",
    "```json",
    JSON.stringify(findings, null, 2),
    "```",
    "</details>",
  ].join("\n");
}
