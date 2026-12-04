import { invalid, type ScaffoldError } from "@scaffold/platform-core";
import { DIAGRAM_ID, DIAGRAM_ID_RULE } from "../model/diagram-id.js";
import { MAX_DIAGRAM_OPS } from "../ops/op.shapes.js";
import { findInlineClose, PLAIN_LINK, TEXT_LINKS } from "./mermaid-links.js";
import { MERMAID_SHAPES } from "./mermaid-shapes.js";
import { mermaidStatements, type MermaidStatement } from "./mermaid-statements.js";
import { decodeMermaidText } from "./mermaid-text.js";

/** What a Mermaid flowchart holds, as the groups, nodes and edges a new diagram starts with. */
export interface MermaidImport {
  /** The flowchart's direction. Diagrams don't store one (the canvas lays out top to bottom), so it is reported, not kept. */
  direction: "TB" | "BT" | "LR" | "RL";
  groups: { id: string; label: string; parent?: string }[];
  nodes: { id: string; label: string; kind?: string; group?: string }[];
  edges: { id: string; from: string; to: string; label?: string; bidirectional?: boolean }[];
}

/** The largest Mermaid text read, in characters. */
export const MAX_MERMAID = 200_000;
const MAX_LABEL = 200;

const SUPPORTED =
  'The import reads Mermaid flowcharts: a first line "flowchart TD" (or graph, with TB, TD, BT, LR or RL); nodes as id, id[label], id("label"), id[(database)] and Mermaid\'s other bracket shapes; edges such as -->, ---, -.->, ==> and <-->, labelled with |label| or -- label -->, chained (a --> b --> c) and with & (a & b --> c); subgraph id[label] ... end; and %% comments. Styling (classDef, class, style, linkStyle, click, :::) isn\'t stored in a diagram: remove those lines.';

/**
 * Reads the flowchart subset of Mermaid (diagram.md §5, decisions.md D56) into the groups, nodes and
 * edges a diagram starts with. Pure: `DiagramService.createDiagram` passes the result through the
 * same checks and placement as a create from JSON. Anything outside the subset fails with
 * VALIDATION naming the line, rather than being dropped.
 *
 * - A node's label is its text (entity codes such as `#quot;` decoded, `<br>` a line break), or its
 *   id when it has none; a node defined twice takes its last label and shape. A cylinder `[(...)]`
 *   suggests kind `database` (`mermaid-shapes.ts`); other shapes import as plain nodes.
 * - A node belongs to the first subgraph it is mentioned in; mentions outside any subgraph don't
 *   claim it, so a flowchart that draws its edges first and fills its subgraphs later imports as drawn.
 * - Edges take their label from `|label|` or `-- label -->`. `<-->` is a two-way edge; the line's
 *   style (dotted, thick, no arrowhead) isn't stored. Edge ids are "from-to" ("-2", "-3" on repeats).
 * - A subgraph without an id takes one made from its title, picked once every node id is known so
 *   it never takes a node's id.
 */
export function importMermaid(text: string): MermaidImport {
  if (text.length > MAX_MERMAID) {
    throw invalid(`The Mermaid text is ${text.length} characters; the import reads at most ${MAX_MERMAID}.`, "Split it into several diagrams, linked from each other's nodes.");
  }
  const statements = mermaidStatements(text);
  const first = statements[0];
  if (!first) throw invalid("The Mermaid text is empty.", SUPPORTED);
  const header = /^(?:flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?$/i.exec(first.text);
  if (!header) {
    const hint = first.text === "---" ? `Remove the front matter (the --- block) and start with "flowchart TD". ${SUPPORTED}` : SUPPORTED;
    throw lineError(first, "only Mermaid flowcharts can be imported, starting with a line such as \"flowchart TD\".", hint);
  }
  const reader = new FlowchartReader();
  for (const st of statements.slice(1)) reader.statement(st);
  const result = reader.finish(first);
  const direction = (header[1]?.toUpperCase() ?? "TB").replace("TD", "TB") as MermaidImport["direction"];
  return { direction, ...result };
}

interface NodeSeen {
  id: string;
  label?: string;
  kind?: string;
  group?: string;
  /** Where it was first mentioned, for errors. */
  at: MermaidStatement;
}

class FlowchartReader {
  private readonly nodes = new Map<string, NodeSeen>();
  /** `titled`: written by title alone, so its id is a placeholder until `finish` picks one. */
  private readonly groups: (MermaidImport["groups"][number] & { at: MermaidStatement; titled?: boolean })[] = [];
  private readonly edges: { from: string; to: string; label?: string; bidirectional?: boolean }[] = [];
  /** The open subgraphs, innermost last. */
  private readonly open: string[] = [];

  statement(st: MermaidStatement) {
    const t = st.text;
    const keyword = /^(\w+)\b/.exec(t)?.[1];
    if (keyword === "subgraph") return this.subgraph(st, t.slice("subgraph".length).trim());
    if (t === "end") {
      if (!this.open.pop()) throw lineError(st, '"end" without a subgraph to close.');
      return;
    }
    if (keyword === "direction" && /^direction\s+(TB|TD|BT|LR|RL)$/i.test(t)) return; // a subgraph's direction: not stored, like the flowchart's
    if (keyword && ["classDef", "class", "style", "linkStyle", "click"].includes(keyword) && /^\w+\s/.test(t)) {
      throw lineError(st, `${keyword} lines are styling or interaction, which a diagram doesn't store.`, `Remove that line (and any other ${keyword} lines), then import again. A node's kind, description and links are set with edit_diagram after the import.`);
    }
    if (keyword && ["title", "accTitle", "accDescr"].includes(keyword)) {
      throw lineError(st, `${keyword} isn't read by the import.`, "Remove that line; the diagram's title is create_diagram's `title`.");
    }
    this.chain(st);
  }

  finish(header: MermaidStatement): Omit<MermaidImport, "direction"> {
    if (this.open.length) {
      const g = this.groups.find((x) => x.id === this.open[this.open.length - 1])!;
      throw lineError(g.at, `subgraph "${g.titled ? g.label : g.id}" is never closed.`, 'Add an "end" line after its last node.');
    }
    const groupIds = new Set(this.groups.filter((g) => !g.titled).map((g) => g.id));
    for (const node of this.nodes.values()) {
      if (groupIds.has(node.id)) {
        throw lineError(node.at, `"${node.id}" is a subgraph; a diagram's edges and nodes can't be subgraphs.`, "Connect a node inside the subgraph instead, or rename the node.");
      }
    }
    const used = new Set([...this.nodes.keys(), ...groupIds]);
    this.nameTitledGroups(used);
    const edges = this.edges.map((e) => ({ id: uniqueId(`${e.from}-${e.to}`, used), ...e }));
    const nodes = [...this.nodes.values()].map(({ id, label, kind, group }) => ({ id, label: label || id, ...(kind ? { kind } : {}), ...(group ? { group } : {}) }));
    const groups = this.groups.map(({ id, label, parent }) => ({ id, label, ...(parent ? { parent } : {}) }));
    const total = nodes.length + edges.length + groups.length;
    if (total > MAX_DIAGRAM_OPS) {
      throw invalid(`The flowchart has ${total} nodes, edges and subgraphs together; one import takes at most ${MAX_DIAGRAM_OPS}.`, "Import part of it, then add the rest with edit_diagram, or split it into several diagrams.");
    }
    return { groups, nodes, edges };
  }

  private subgraph(st: MermaidStatement, rest: string) {
    let id: string | undefined;
    let label: string;
    const bracketed = /^(\S+?)\s*\[(.*)\]$/.exec(rest);
    if (bracketed) {
      id = bracketed[1]!;
      label = labelText(st, bracketed[2]!);
    } else if (rest && DIAGRAM_ID.test(rest)) {
      id = label = rest;
    } else if (rest) {
      // Title alone (`subgraph "API"`, `subgraph API Layer`): Mermaid gives it an id of its own, so
      // `finish` picks one once every node id is known; until then a placeholder no id can match.
      label = labelText(st, rest);
    } else {
      throw lineError(st, "a subgraph needs an id or a title: subgraph id[Title].");
    }
    const parent = this.open[this.open.length - 1];
    if (id === undefined) {
      const placeholder = ` titled ${this.groups.length}`;
      this.groups.push({ id: placeholder, label, ...(parent ? { parent } : {}), at: st, titled: true });
      this.open.push(placeholder);
      return;
    }
    checkId(st, id, "subgraph");
    if (this.groups.some((g) => g.id === id)) throw lineError(st, `subgraph "${id}" is defined twice.`, "Give each subgraph its own id.");
    this.groups.push({ id, label: label || id, ...(parent ? { parent } : {}), at: st });
    this.open.push(id);
  }

  /** Gives each title-only subgraph an id from its title, unique against `used` (every node and subgraph id), which it is added to. */
  private nameTitledGroups(used: Set<string>) {
    const names = new Map<string, string>();
    for (const g of this.groups) {
      if (!g.titled) continue;
      const id = uniqueId(slug(g.label), used);
      names.set(g.id, id);
      g.id = id;
      g.label ||= id;
    }
    if (!names.size) return;
    for (const g of this.groups) if (g.parent !== undefined) g.parent = names.get(g.parent) ?? g.parent;
    for (const n of this.nodes.values()) if (n.group !== undefined) n.group = names.get(n.group) ?? n.group;
  }

  /** A statement of nodes and edges: `a`, `a[Label]`, `a --> b --> c`, `a & b -->|x| c`. */
  private chain(st: MermaidStatement) {
    const cur = { s: st.text, i: 0 };
    let left = this.nodeGroup(st, cur);
    for (;;) {
      skipSpace(cur);
      if (cur.i >= cur.s.length) return;
      const link = readLink(st, cur);
      skipSpace(cur);
      const right = this.nodeGroup(st, cur);
      for (const from of left) for (const to of right) this.edges.push({ from, to, ...(link.label ? { label: link.label } : {}), ...(link.bidirectional ? { bidirectional: true } : {}) });
      left = right;
    }
  }

  private nodeGroup(st: MermaidStatement, cur: Cursor): string[] {
    const ids = [this.node(st, cur)];
    for (;;) {
      const save = cur.i;
      skipSpace(cur);
      if (cur.s[cur.i] !== "&") {
        cur.i = save;
        return ids;
      }
      cur.i++;
      skipSpace(cur);
      ids.push(this.node(st, cur));
    }
  }

  private node(st: MermaidStatement, cur: Cursor): string {
    const m = /^[A-Za-z0-9_]+/.exec(cur.s.slice(cur.i));
    if (!m) throw unreadable(st, cur, "a node id");
    const id = m[0];
    if (id === "end" || id === "subgraph") throw lineError(st, `"${id}" can't be used as a node id here.`, `Rename the node, e.g. "${id}_node".`);
    checkId(st, id, "node");
    cur.i += id.length;
    let seen = this.nodes.get(id);
    if (!seen) this.nodes.set(id, (seen = { id, at: st }));
    const group = this.open[this.open.length - 1];
    if (group && !seen.group) seen.group = group;

    const next = cur.s.slice(cur.i);
    if (next.startsWith(":::")) throw lineError(st, "::: classes are styling, which a diagram doesn't store.", `Remove the :::class after "${id}".`);
    if (next.startsWith("@{")) throw lineError(st, "@{ ... } shapes aren't read by the import.", `Write the node with brackets instead, e.g. ${id}[Label] or ${id}[(Database)].`);
    const shape = MERMAID_SHAPES.find((s) => next.startsWith(s.open));
    if (!shape) return id;
    cur.i += shape.open.length;
    const text = readUntil(st, cur, shape.close, `the end of node "${id}" (${shape.close.join(" or ")})`);
    seen.label = labelText(st, text);
    if (shape.kind) seen.kind = shape.kind;
    else delete seen.kind;
    return id;
  }

}

interface Cursor {
  s: string;
  i: number;
}

interface Link {
  label?: string;
  bidirectional: boolean;
}

/** The link at the cursor (`-->`, `-- label -->`, `<-->|label|`, ...), with its label. */
function readLink(st: MermaidStatement, cur: Cursor): Link {
  const rest = cur.s.slice(cur.i);
  if (rest.startsWith("~~~")) throw lineError(st, "~~~ (an invisible link) only arranges nodes; a diagram stores connections, and lays nodes out itself.", "Remove the ~~~ link, or make it a real edge with -->.");
  let label: string | undefined;
  let bidirectional: boolean;
  const text = TEXT_LINKS.map((t) => ({ t, m: t.open.exec(rest) })).find((x) => x.m);
  const after = text ? cur.i + text.m![0].length : 0;
  // `-- label -->` only when it closes (outside quotes); otherwise read it as a plain link, which says what's wrong.
  const close = text ? findInlineClose(cur.s, after, text.t.close) : null;
  if (text && close) {
    label = labelText(st, cur.s.slice(after, close.index).trim());
    bidirectional = checkEnds(st, !!text.m![1], close.marker);
    cur.i = close.end;
  } else {
    const plain = PLAIN_LINK.exec(rest);
    if (!plain) throw unreadable(st, cur, "a link such as --> or a node");
    bidirectional = checkEnds(st, !!plain[1], plain[2]);
    cur.i += plain[0].length;
  }
  const save = cur.i;
  skipSpace(cur);
  if (cur.s[cur.i] === "|") {
    cur.i++;
    label = labelText(st, readUntil(st, cur, ["|"], "the closing | of the edge label"));
  } else cur.i = save;
  return { ...(label ? { label } : {}), bidirectional };
}

/** true for a two-way link (`<-->`); a `<` without an arrowhead at the other end can't be read. */
function checkEnds(st: MermaidStatement, start: boolean, end: string | undefined): boolean {
  if (start && end !== ">") throw lineError(st, 'a link that starts with "<" must end with ">" (a two-way link: <-->).');
  return start;
}

/** The text from the cursor up to the first of `closers` (outside quotes), moving past the closer. */
function readUntil(st: MermaidStatement, cur: Cursor, closers: readonly string[], what: string): string {
  let quoted = false;
  for (let j = cur.i; j < cur.s.length; j++) {
    if (cur.s[j] === '"') quoted = !quoted;
    if (quoted) continue;
    const closer = closers.find((c) => cur.s.startsWith(c, j));
    if (closer) {
      const text = cur.s.slice(cur.i, j);
      cur.i = j + closer.length;
      return text;
    }
  }
  throw lineError(st, `couldn't find ${what}.`);
}

/** A label as written (quoted or not) as plain text, trimmed and checked for length. */
function labelText(st: MermaidStatement, raw: string): string {
  let t = raw.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1);
  const label = decodeMermaidText(t).trim();
  if (label.length > MAX_LABEL) throw lineError(st, `a label is ${label.length} characters; labels hold at most ${MAX_LABEL}.`, "Shorten it; a longer text belongs in the node's description (edit_diagram's update_node).");
  return label;
}

function checkId(st: MermaidStatement, id: string, what: string) {
  if (!DIAGRAM_ID.test(id)) throw lineError(st, `"${id}" can't be a ${what} id in a diagram.`, `${DIAGRAM_ID_RULE} Rename it in the Mermaid text.`);
}

function skipSpace(cur: Cursor) {
  while (cur.i < cur.s.length && /\s/.test(cur.s[cur.i]!)) cur.i++;
}

/** A readable id from a subgraph's title: letters, digits, "_", "." and "-". */
function slug(title: string): string {
  const s = title.replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").replace(/-+$/, "").slice(0, 60);
  return s || "group";
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base.length <= 64 ? base : base.slice(0, 64);
  for (let n = 2; taken.has(id) || !DIAGRAM_ID.test(id); n++) id = `${base.slice(0, 60)}-${n}`;
  taken.add(id);
  return id;
}

function unreadable(st: MermaidStatement, cur: Cursor, expected: string): ScaffoldError {
  const at = cur.s.slice(cur.i, cur.i + 30);
  return lineError(st, at ? `expected ${expected} at "${at}".` : `expected ${expected} at the end of the line.`);
}

function lineError(st: MermaidStatement, message: string, hint: string = SUPPORTED): ScaffoldError {
  const shown = st.text.length > 80 ? `${st.text.slice(0, 80)}…` : st.text;
  return invalid(`Mermaid line ${st.line} (${shown}): ${message}`, hint);
}
