import type { BriefingDTO, BriefingPullRequestDTO, BriefingRelation, BriefingRunDTO, BriefingTaskLinkDTO } from "./briefing.dto.js";

/** At most this many of a related or open task's files are listed in the text; the DTO has them all. */
const FILES_PER_TASK = 15;

const RELATION: Record<BriefingRelation, string> = { depends_on: "dependency", parent: "parent", sibling: "sibling", mentioned: "named in the description" };

const code = (s: string) => `\`${s.replace(/`/g, "'")}\``;
const taskLine = (t: BriefingTaskLinkDTO) => `${t.ref} ${t.title} (${t.status})`;
const prText = (p: BriefingPullRequestDTO) => `${p.url}${p.state ? ` (${p.state})` : ""}`;
const runText = (r: BriefingRunDTO) => `run ${r.attempt}: ${r.status}${r.pr ? `, ${r.pr}` : ""}`;
const fileList = (files: readonly string[]) =>
  files.slice(0, FILES_PER_TASK).map(code).join(", ") + (files.length > FILES_PER_TASK ? ` and ${files.length - FILES_PER_TASK} more` : "");

/**
 * The description's headings moved below the briefing's own (`#` becomes `###`, capped at `######`),
 * outside code fences. A fence closes only on a line of the opening fence's character, at least as
 * long and with nothing after it (CommonMark), so a ~~~ inside a ``` block doesn't end it.
 */
function nested(markdown: string): string {
  let fence: { char: string; length: number } | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (marker && marker[1]![0] === fence.char && marker[1]!.length >= fence.length && !marker[2]!.trim()) fence = null;
        return line;
      }
      // A backtick fence's info string can't hold a backtick, so such a line is no fence.
      if (marker && !(marker[1]![0] === "`" && marker[2]!.includes("`"))) {
        fence = { char: marker[1]![0]!, length: marker[1]!.length };
        return line;
      }
      const heading = /^( {0,3})(#{1,6})(\s.*|)$/.exec(line);
      return heading ? `${heading[1]}${"#".repeat(Math.min(6, heading[2]!.length + 2))}${heading[3]}` : line;
    })
    .join("\n");
}

/**
 * The briefing as markdown, for the runner to put in a build agent's prompt after its short start
 * (D76 (5)). Sections with nothing in them are left out. Pure.
 */
export function briefingText(b: Omit<BriefingDTO, "markdown">): string {
  const t = b.task;
  const out: string[] = [];
  out.push(`# Briefing for ${t.ref}: ${t.title}`, "");
  out.push(
    "Assembled by scaffold from the tracker when this build started, so you can skip most of the looking around: the task, what it names, the files earlier related tasks touched and the open PRs that may touch the same files. `get_task` has the full record.",
    "",
  );

  out.push("## The task", "");
  const facts = [`Space ${t.space}`, `list ${t.list}`, `status ${t.status}`];
  if (t.priority) facts.push(`priority ${t.priority}`);
  out.push(`${facts.join(", ")}.`);
  if (t.parent) out.push(`Parent: ${taskLine(t.parent)}.`);
  if (t.depends_on.length) out.push(`Depends on: ${t.depends_on.map(taskLine).join("; ")}.`);
  out.push("", t.description?.trim() ? nested(t.description.trim()) : "(no description)", "");
  if (t.attachments.length) {
    out.push("Attached:");
    for (const a of t.attachments) out.push(`- ${a.uri} (${a.kind})${a.title ? ` ${a.title}` : ""}`);
    out.push("");
  }
  if (t.pull_requests.length) out.push(`Its pull requests: ${t.pull_requests.map(prText).join("; ")}.`, "");
  if (t.runs.length) out.push(`Its earlier runs: ${t.runs.map(runText).join("; ")}.`, "");
  if (t.comments.length) {
    out.push(`### Latest comments (${t.comments.length})`, "");
    for (const c of t.comments) out.push(`- **${c.kind}** by ${c.author}, ${c.created_at}:`, ...c.body.split("\n").map((l) => `  ${l}`));
    out.push("");
  }

  const m = b.mentions;
  const named: string[] = [];
  if (m.decisions.length) named.push(`- Decisions: ${m.decisions.map((d) => (d.parts.length ? `${d.id} (${d.parts.join(", ")})` : d.id)).join(", ")}`);
  if (m.questions.length) named.push(`- Open questions: ${m.questions.join(", ")}`);
  if (m.docs.length) named.push(`- Docs: ${m.docs.map((d) => code(d.path) + (d.sections.length ? ` ${d.sections.join(", ")}` : "")).join(", ")}`);
  if (m.paths.length) named.push(`- Paths: ${m.paths.map(code).join(", ")}`);
  if (m.tasks.length) named.push(`- Tasks: ${m.tasks.join(", ")}`);
  if (m.links.length) named.push(`- Links: ${m.links.join(", ")}`);
  if (named.length) out.push("## What the description names", "", ...named, "");

  if (b.related.length) {
    out.push("## Related tasks", "");
    for (const r of b.related) {
      out.push(`- ${taskLine(r)}, ${r.relations.map((x) => RELATION[x]).join(", ")}`);
      if (r.pull_requests.length) out.push(`  - PRs: ${r.pull_requests.map(prText).join("; ")}`);
      if (r.files.length) out.push(`  - Files: ${fileList(r.files)}`);
    }
    out.push("");
  }

  if (b.files.length) {
    out.push("## Files earlier related tasks touched", "", "Most touched first; likely places to start reading.", "");
    for (const f of b.files) out.push(`- ${code(f.path)} (${f.tasks.join(", ")})`);
    out.push("");
  }

  const overlapping = b.open_pull_requests.filter((p) => p.overlap.length);
  const others = b.open_pull_requests.filter((p) => !p.overlap.length);
  const openLine = (p: (typeof b.open_pull_requests)[number]) =>
    `- ${taskLine(p)}${p.run_status === "waiting" ? ", waiting for the person to merge" : p.run_status === "active" ? ", being built" : ""}: ${p.pull_requests.map(prText).join("; ")}`;
  if (overlapping.length) {
    out.push("## Open PRs touching the same files", "", "Expect conflicts with these when they merge first; keep changes to shared files small.", "");
    for (const p of overlapping) out.push(openLine(p), `  - Same files: ${fileList(p.overlap)}`);
    out.push("");
  }
  if (others.length) {
    out.push(`## Other open PRs in ${t.space}`, "");
    for (const p of others) out.push(openLine(p) + (p.files.length ? `; files: ${fileList(p.files)}` : ""));
    out.push("");
  }
  return out.join("\n").trimEnd() + "\n";
}
