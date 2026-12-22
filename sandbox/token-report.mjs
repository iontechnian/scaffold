#!/usr/bin/env node
// Where Claude Code's tokens went: reads the session transcripts of one project (subagents included)
// and prints totals, a cost-weighted share per agent type and per task, context sizes and tool use.
// See docs/sandbox.md ("Token report") and docs/pipeline.md.
//
//   node sandbox/token-report.mjs                      # this checkout's transcripts
//   node sandbox/token-report.mjs --since 2026-12-05   # only turns from that time on
//   node sandbox/token-report.mjs --dir ~/.claude/projects/-workspace-scaffold --json
//
// Plain Node, no dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Price of each kind of token relative to plain input, as Anthropic prices them. Only the ratios
// matter: the report shows shares, never money.
const WEIGHT = { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 };

const USAGE = `usage: node sandbox/token-report.mjs [--dir <project transcripts dir>] [--since <ISO date>] [--until <ISO date>] [--top <n>] [--json]`;

function parseArgs(argv) {
  const opts = { dir: null, since: null, until: null, top: 25, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs a value`);
      return v;
    };
    if (a === "--dir") opts.dir = value();
    else if (a === "--since") opts.since = date(value(), a);
    else if (a === "--until") opts.until = date(value(), a);
    else if (a === "--top") opts.top = Number(value());
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`unknown argument ${a}`);
  }
  if (!Number.isInteger(opts.top) || opts.top < 1) fail("--top takes a positive whole number");
  return opts;
}

function date(text, flag) {
  const t = Date.parse(text);
  if (Number.isNaN(t)) fail(`${flag} takes an ISO date or datetime, e.g. 2026-12-05 or 2026-12-05T14:00:00Z`);
  return t;
}

function fail(message) {
  console.error(`token-report: ${message}\n${USAGE}`);
  process.exit(2);
}

// Claude Code keeps a project's transcripts in ~/.claude/projects/<cwd with every other character as ->.
function defaultDir() {
  const name = path.resolve(process.cwd()).replace(/[^A-Za-z0-9]/g, "-");
  return path.join(os.homedir(), ".claude", "projects", name);
}

function transcripts(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".jsonl")) out.push(p);
    }
  };
  walk(dir);
  return out;
}

function readSidecar(file, suffix) {
  try {
    return JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/, suffix), "utf8"));
  } catch {
    return {};
  }
}

const readMeta = (file) => readSidecar(file, ".meta.json");

// A /code-review run is a subagent whose first prompt carries the recipe it runs, e.g.
// "`high effort → 4 inline angles ...`"; its assistant entries say the reasoning effort it ran at.
// The two differ: `medium` has no recipe of its own and runs high's at medium reasoning effort
// (decisions.md D93), so the report shows both. A background run also has a `.forked-skill.json`
// beside it naming the level it was asked for.
function recipeOf(prompt) {
  const m = prompt.match(/`(\w+) effort →[^`]*`/) ?? prompt.match(/`(minimal) prompt →[^`]*`/);
  return m && /reviewing for|review target/i.test(prompt) ? m[1] : null;
}

function reviewLabel(r) {
  const asked = r.asked ?? r.effort ?? "?";
  return `${asked}: ${r.recipe} recipe, ${r.effort ?? "?"} reasoning`;
}

const TASK_REF = /\b[A-Z][A-Z]{1,9}-\d+\b/;

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => (typeof c?.text === "string" ? c.text : "")).join(" ");
  return "";
}

// Review subagents are started on a PR, not a task: "/code-review high 23" or "review PR #23" counts as "PR #23".
function prLabel(description, prompt) {
  const fromDescription = /review/i.test(description ?? "") ? String(description).match(/\b(\d+)\b/) : null;
  const pr = fromDescription ?? prompt.match(/\bPR #?(\d+)\b|\/pull\/(\d+)\b/);
  return pr ? `PR #${pr[1] ?? pr[2]}` : null;
}

// A tool call's category, so the report can say what a session spent its turns on.
function category(name, input = {}) {
  if (name === "Read") {
    const f = String(input.file_path ?? "");
    if (/\.(png|jpe?g|gif|webp)$/i.test(f)) return "read: image";
    return /\.md$/i.test(f) ? "read: doc" : "read: code";
  }
  if (name.startsWith("mcp__")) return `mcp: ${name.split("__").slice(2).join("__")}`;
  if (name === "Agent" || name === "Task") return `agent: ${input.subagent_type ?? "general-purpose"}`;
  if (name !== "Bash") return name;
  const c = String(input.command ?? "");
  if (/\bsmoke\b/.test(c)) return "bash: smoke";
  if (/npm (run )?test\b|vitest/.test(c)) return "bash: test";
  if (/npm (ci|install|run build|run typecheck)\b|\btsc\b/.test(c)) return "bash: build/install";
  if (/playwright|chromium|screenshot/i.test(c)) return "bash: browser";
  if (/(^|[\s;&|(])gh\s/.test(c)) return "bash: gh";
  if (/(^|[\s;&|(])git\s/.test(c)) return "bash: git";
  if (/(^|[\s;&|(])(cat|sed -n|head|tail|less)\s/.test(c)) return /\.md\b/.test(c) ? "bash: read doc" : "bash: read code";
  if (/(^|[\s;&|(])(grep|rg|find|ls)\s/.test(c)) return "bash: search";
  return "bash: other";
}

function resultSize(content) {
  if (typeof content === "string") return { chars: content.length, images: 0 };
  let chars = 0;
  let images = 0;
  for (const c of Array.isArray(content) ? content : []) {
    if (c?.type === "image") images++;
    else chars += typeof c?.text === "string" ? c.text.length : JSON.stringify(c ?? "").length;
  }
  return { chars, images };
}

function inWindow(ts, opts) {
  if (opts.since === null && opts.until === null) return true;
  const t = Date.parse(ts ?? "");
  if (Number.isNaN(t)) return false;
  return (opts.since === null || t >= opts.since) && (opts.until === null || t < opts.until);
}

function readSession(file, opts) {
  const meta = readMeta(file);
  const s = {
    file,
    kind: meta.agentType ?? (file.includes(`${path.sep}subagents${path.sep}`) ? "subagent" : "main session"),
    task: null,
    model: meta.model ?? null,
    review: null,
    turns: 0,
    input: 0,
    cacheWrite: 0,
    cacheRead: 0,
    output: 0,
    firstContext: null,
    lastContext: 0,
    maxContext: 0,
    tools: {},
    first: null,
    last: null,
  };
  const pending = new Map();
  let firstPrompt = true;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    const m = j.message;
    if (!m) continue;
    // The first prompt names the task. A skill's prompt (e.g. /code-review's) is marked isMeta, so
    // only harness notes are skipped, by their tags.
    // Sessions the runner starts with the Agent SDK (RUN-5) are top-level sessions too, but not a
    // coordinator: their entries say `entrypoint: "sdk-..."`, and their first prompt names the task.
    if (s.kind === "main session" && typeof j.entrypoint === "string" && j.entrypoint.startsWith("sdk")) s.kind = "runner agent";
    if (j.type === "user" && firstPrompt) {
      const text = textOf(m.content).trim();
      if (text && !text.startsWith("<")) {
        firstPrompt = false;
        const recipe = s.kind === "main session" ? null : recipeOf(text);
        if (recipe) s.review = { recipe, asked: readSidecar(file, ".forked-skill.json").effort ?? null, effort: null };
        if (s.kind !== "main session") s.task = text.match(TASK_REF)?.[0] ?? prLabel(meta.description, text) ?? null;
      }
    }
    const counted = inWindow(j.timestamp, opts);
    if (j.type === "assistant" && m.usage && counted) {
      const u = m.usage;
      const context = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      s.turns++;
      s.input += u.input_tokens ?? 0;
      s.cacheWrite += u.cache_creation_input_tokens ?? 0;
      s.cacheRead += u.cache_read_input_tokens ?? 0;
      s.output += u.output_tokens ?? 0;
      s.firstContext ??= context;
      s.lastContext = context;
      s.maxContext = Math.max(s.maxContext, context);
      if (m.model && m.model !== "<synthetic>") s.model ??= m.model;
      if (s.review && typeof j.effort === "string") s.review.effort ??= j.effort;
      s.first ??= j.timestamp;
      s.last = j.timestamp ?? s.last;
      for (const c of m.content ?? []) {
        if (c.type !== "tool_use") continue;
        const cat = category(c.name, c.input);
        pending.set(c.id, cat);
        s.tools[cat] ??= { calls: 0, chars: 0, images: 0 };
        s.tools[cat].calls++;
      }
    }
    if (j.type === "user" && Array.isArray(m.content)) {
      for (const c of m.content) {
        const cat = c?.type === "tool_result" ? pending.get(c.tool_use_id) : undefined;
        if (!cat) continue;
        const size = resultSize(c.content);
        s.tools[cat].chars += size.chars;
        s.tools[cat].images += size.images;
      }
    }
  }
  s.cost = s.input * WEIGHT.input + s.cacheWrite * WEIGHT.cacheWrite + s.cacheRead * WEIGHT.cacheRead + s.output * WEIGHT.output;
  return s;
}

function sum(sessions) {
  const t = { sessions: 0, turns: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, cost: 0, firstContext: 0, lastContext: 0 };
  for (const s of sessions) {
    t.sessions++;
    for (const k of ["turns", "input", "cacheWrite", "cacheRead", "output", "cost"]) t[k] += s[k];
    t.firstContext += s.firstContext ?? 0;
    t.lastContext += s.lastContext;
  }
  return t;
}

function groupBy(sessions, key) {
  const groups = new Map();
  for (const s of sessions) {
    const k = key(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  return [...groups].map(([name, list]) => ({ name, ...sum(list) })).sort((a, b) => b.cost - a.cost);
}

function tools(sessions) {
  const t = new Map();
  for (const s of sessions)
    for (const [cat, v] of Object.entries(s.tools)) {
      const x = t.get(cat) ?? { name: cat, calls: 0, chars: 0, images: 0 };
      x.calls += v.calls;
      x.chars += v.chars;
      x.images += v.images;
      t.set(cat, x);
    }
  return [...t.values()].sort((a, b) => b.chars - a.chars || b.calls - a.calls);
}

const k = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const pct = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "-");

function table(headers, rows) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells) => cells.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join("  ");
  return [line(headers), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

function groupRows(groups, total) {
  return groups.map((g) => [
    g.name,
    g.sessions,
    g.turns,
    k(g.turns ? (g.input + g.cacheWrite + g.cacheRead) / g.turns : 0),
    k(g.sessions ? g.firstContext / g.sessions : 0),
    k(g.sessions ? g.lastContext / g.sessions : 0),
    pct(g.cost, total.cost),
  ]);
}

const GROUP_HEADERS = ["", "sessions", "turns", "avg ctx/turn", "avg first ctx", "avg last ctx", "cost share"];

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dir = opts.dir ?? defaultDir();
  if (!fs.existsSync(dir)) fail(`no transcripts at ${dir} (pass --dir)`);
  const sessions = transcripts(dir)
    .map((f) => readSession(f, opts))
    .filter((s) => s.turns > 0);
  const total = sum(sessions);
  const byKind = groupBy(sessions, (s) => s.kind);
  const byTask = groupBy(sessions.filter((s) => s.kind !== "main session"), (s) => s.task ?? "(no task ref)");
  const byModel = groupBy(sessions, (s) => s.model ?? "(unknown)");
  const byTool = tools(sessions);
  const byReview = groupBy(sessions.filter((s) => s.review), (s) => reviewLabel(s.review));

  if (opts.json) {
    console.log(JSON.stringify({ dir, since: opts.since, until: opts.until, weights: WEIGHT, total, byKind, byModel, byTask, byReview, byTool }, null, 2));
    return;
  }

  const window = [opts.since && `since ${new Date(opts.since).toISOString()}`, opts.until && `until ${new Date(opts.until).toISOString()}`].filter(Boolean).join(", ");
  const firstTs = sessions.map((s) => s.first).filter(Boolean).sort()[0];
  const lastTs = sessions.map((s) => s.last).filter(Boolean).sort().at(-1);
  console.log(`Token report for ${dir}${window ? ` (${window})` : ""}`);
  console.log(`${total.sessions} sessions, ${total.turns} turns, ${firstTs?.slice(0, 16) ?? "-"} to ${lastTs?.slice(0, 16) ?? "-"}`);
  console.log(`input ${k(total.input)}, cache write ${k(total.cacheWrite)}, cache read ${k(total.cacheRead)}, output ${k(total.output)}`);
  const c = total.cost;
  console.log(
    `cost-weighted (input 1, cache write ${WEIGHT.cacheWrite}, cache read ${WEIGHT.cacheRead}, output ${WEIGHT.output}): ` +
      `cache read ${pct(total.cacheRead * WEIGHT.cacheRead, c)}, cache write ${pct(total.cacheWrite * WEIGHT.cacheWrite, c)}, output ${pct(total.output * WEIGHT.output, c)}, input ${pct(total.input, c)}`,
  );
  console.log("Cost is roughly turns x context: every turn re-sends the conversation so far.\n");

  console.log("By agent type");
  console.log(table(GROUP_HEADERS, groupRows(byKind, total)) + "\n");
  console.log("By model");
  console.log(table(GROUP_HEADERS, groupRows(byModel, total)) + "\n");
  if (byReview.length) {
    console.log("/code-review runs: level asked for, then the recipe its prompt ran and the reasoning effort");
    console.log(table(GROUP_HEADERS, groupRows(byReview, total)) + "\n");
  }
  console.log(`By task (subagent sessions, by the first task ref in their prompt, or the PR a review ran on; top ${opts.top})`);
  console.log(table(GROUP_HEADERS, groupRows(byTask.slice(0, opts.top), total)) + "\n");
  console.log("Tool calls by category (result size is text only; images are counted apart)");
  console.log(
    table(
      ["", "calls", "result chars", "avg chars", "images"],
      byTool.map((t) => [t.name, t.calls, k(t.chars), k(t.calls ? t.chars / t.calls : 0), t.images || ""]),
    ),
  );
}

main();
