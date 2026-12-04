import type { DiagramDocument, DiagramEdge, DiagramGroup, DiagramNode } from "../model/diagram.types.js";

/**
 * The outline: a diagram as compact text for agents (docs/suite/diagram.md §5), cheap to read and
 * easy to reason about. `get_diagram` returns it by default, and a diagram doc's `get_doc` includes it.
 * Pure: the links come already described (`OutlineLink`, from `describeDiagramLinks`), so this file
 * never reads anything.
 *
 * ```
 * Diagram: System overview (doc://arch/system-overview), version 4, 6 nodes, 7 edges, 1 group
 *
 * [group server] Server: the one Node process.
 *   api (service): HTTP API. Hono routes, bearer auth. links: file://packages/scaffold-server
 * db (database): SQLite or Postgres.
 *
 * web -> api : HTTP /api (calls) [edge web-api]
 * ```
 *
 * Groups come first, each with its nodes and then its subgroups indented under it, then the nodes in
 * no group, then the edges. A description is cut to its first sentence ("…" marks the cut); `node`
 * (`nodeOutline`) shows one node in full. Links show their readable form, with "(missing)" when the
 * object they point at doesn't exist.
 */

/** One link as the outline shows it. */
export interface OutlineLink {
  /** The form to show: the readable one (`task://TASKER-12`), or the link as stored when it has none. */
  shown: string;
  /** The linked object's title, when the link is checked and the object exists. */
  title: string | null;
  /** true when the link's scheme is checked and the object doesn't exist (or the link can't be read). */
  missing: boolean;
}

/** Where the diagram is, for the outline's first line. */
export interface OutlineHeader {
  title: string;
  /** The readable link, `doc://arch/system-overview`. */
  uri: string;
  version: number;
}

/** How links are looked up: by the URI as stored. A link the map lacks is shown as stored. */
export type OutlineLinks = ReadonlyMap<string, OutlineLink>;

const INDENT = "  ";
/** A first sentence longer than this is cut too. */
const MAX_SUMMARY = 200;

/** The whole diagram as text. */
export function diagramOutline(doc: DiagramDocument, header: OutlineHeader, links: OutlineLinks = new Map()): string {
  const lines = [headerLine(doc, header)];
  if (!doc.nodes.length && !doc.groups.length) {
    lines.push("", "(empty: add nodes, edges and groups with edit_diagram)");
    return lines.join("\n");
  }
  const groupIds = new Set(doc.groups.map((g) => g.id));
  const nodesIn = groupMap(doc.nodes, (n) => (n.group !== undefined && groupIds.has(n.group) ? n.group : null));
  const groupsIn = groupMap(doc.groups, (g) => (g.parent !== undefined && groupIds.has(g.parent) ? g.parent : null));

  const body: string[] = [];
  const writeGroup = (group: DiagramGroup, depth: number, seen: Set<string>) => {
    if (seen.has(group.id)) return; // a cycle: validation refuses it, but never loop on a stored one
    seen.add(group.id);
    body.push(`${INDENT.repeat(depth)}[group ${group.id}] ${group.label}${summaryOf(group.description, ": ")}`);
    for (const node of nodesIn.get(group.id) ?? []) body.push(INDENT.repeat(depth + 1) + nodeLine(node, links));
    for (const child of groupsIn.get(group.id) ?? []) writeGroup(child, depth + 1, seen);
  };
  const seen = new Set<string>();
  for (const group of groupsIn.get(null) ?? []) writeGroup(group, 0, seen);
  // Groups in a stored cycle (validation refuses one) have no root: write them at the top level
  // rather than leave them and their nodes out.
  for (const group of doc.groups) if (!seen.has(group.id)) writeGroup(group, 0, seen);
  for (const node of nodesIn.get(null) ?? []) body.push(nodeLine(node, links));
  lines.push("", ...body);

  if (doc.edges.length) {
    lines.push("", ...doc.edges.map((e) => edgeLine(e, links)));
  }
  return lines.join("\n");
}

/** One node in full: every field, its description whole, its links with their titles, and its edges both ways. */
export function nodeOutline(doc: DiagramDocument, node: DiagramNode, header: OutlineHeader, links: OutlineLinks = new Map()): string {
  const lines = [`Node ${node.id} in diagram ${header.title} (${header.uri}#node=${node.id}), version ${header.version}`, "", `label: ${node.label}`];
  if (node.kind) lines.push(`kind: ${node.kind}`);
  if (node.group !== undefined) {
    const group = doc.groups.find((g) => g.id === node.group);
    lines.push(`group: ${node.group}${group ? ` (${group.label})` : ""}`);
  }
  if (node.tags?.length) lines.push(`tags: ${node.tags.join(", ")}`);
  if (node.description) lines.push("", "description:", node.description.trim());
  if (node.links?.length) lines.push("", "links:", ...node.links.map((l) => `- ${linkInFull(l, links)}`));
  const outgoing = doc.edges.filter((e) => e.from === node.id || (e.bidirectional && e.to === node.id && e.from !== node.id));
  const incoming = doc.edges.filter((e) => e.to === node.id || (e.bidirectional && e.from === node.id && e.to !== node.id));
  lines.push("", outgoing.length ? "outgoing:" : "outgoing: none", ...outgoing.map((e) => `- ${edgeLine(e, links)}`));
  lines.push("", incoming.length ? "incoming:" : "incoming: none", ...incoming.map((e) => `- ${edgeLine(e, links)}`));
  return lines.join("\n");
}

/**
 * The first sentence of a markdown description, on one line: up to the first line break, then up to
 * the first sentence end (".", "!" or "?" before a space), and at most 200 characters; "…" marks a
 * cut. A period after a common abbreviation ("e.g.", "i.e.", "vs.") or before a lowercase word
 * ("etc. and more") doesn't end the sentence.
 */
export function firstSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const line = trimmed.split(/\r?\n/, 1)[0]!.trim();
  let sentence = line;
  for (const end of line.matchAll(/[.!?](?=\s|$)/g)) {
    if (end[0] === "." && !endsSentence(line, end.index)) continue;
    sentence = line.slice(0, end.index + 1);
    break;
  }
  if (sentence.length > MAX_SUMMARY) sentence = sentence.slice(0, MAX_SUMMARY).trimEnd();
  return sentence.length < trimmed.length ? `${sentence}…` : sentence;
}

/**
 * Abbreviations whose period never ends a sentence, lowercase, without their last period. "etc." often
 * does, so it is left to the lowercase rule.
 */
const ABBREVIATIONS = new Set(["e.g", "i.e", "vs", "cf", "approx", "incl", "esp", "fig", "mr", "ms", "mrs", "dr"]);

/** true when the period at `at` ends a sentence: not after an abbreviation, nor before a lowercase word. */
function endsSentence(line: string, at: number): boolean {
  const word = /\S*$/.exec(line.slice(0, at))![0].replace(/^[("'\[]+/, "").toLowerCase();
  if (ABBREVIATIONS.has(word)) return false;
  const next = /^\s+(\S)/.exec(line.slice(at + 1));
  return !next || !/\p{Ll}/u.test(next[1]!);
}

function headerLine(doc: DiagramDocument, header: OutlineHeader): string {
  const counts = [count(doc.nodes.length, "node"), count(doc.edges.length, "edge")];
  if (doc.groups.length) counts.push(count(doc.groups.length, "group"));
  return `Diagram: ${header.title} (${header.uri}), version ${header.version}, ${counts.join(", ")}`;
}

function nodeLine(node: DiagramNode, links: OutlineLinks): string {
  const kind = node.kind ? ` (${node.kind})` : "";
  return `${node.id}${kind}: ${node.label}${summaryOf(node.description, sentenceGap(node.label))}${tagsOf(node.tags)}${linksOf(node.links, links)}`;
}

/** `from -> to : label (kind). First sentence. links: ... [edge id]`; `<->` for a two-way edge. */
function edgeLine(edge: DiagramEdge, links: OutlineLinks): string {
  const arrow = edge.bidirectional ? "<->" : "->";
  const label = edge.label ? ` : ${edge.label}` : "";
  const kind = edge.kind ? ` (${edge.kind})` : "";
  const head = `${edge.from} ${arrow} ${edge.to}${label}${kind}`;
  return `${head}${summaryOf(edge.description, ". ")}${linksOf(edge.links, links)} [edge ${edge.id}]`;
}

function summaryOf(description: string | undefined, gap: string): string {
  const sentence = description ? firstSentence(description) : "";
  return sentence ? `${gap}${sentence}` : "";
}

/** ". " after a label, or just " " when the label already ends a sentence. */
function sentenceGap(label: string): string {
  return /[.!?:]$/.test(label) ? " " : ". ";
}

function tagsOf(tags: string[] | undefined): string {
  return tags?.length ? ` tags: ${tags.join(", ")}` : "";
}

function linksOf(uris: string[] | undefined, links: OutlineLinks): string {
  if (!uris?.length) return "";
  return ` links: ${uris.map((uri) => linkShort(uri, links)).join(", ")}`;
}

function linkShort(uri: string, links: OutlineLinks): string {
  const link = links.get(uri);
  if (!link) return uri;
  return link.missing ? `${link.shown} (missing)` : link.shown;
}

function linkInFull(uri: string, links: OutlineLinks): string {
  const link = links.get(uri);
  if (!link) return uri;
  if (link.missing) return `${link.shown} (missing)`;
  return link.title ? `${link.shown}: ${link.title}` : link.shown;
}

function count(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? "" : "s"}`;
}

function groupMap<T>(items: readonly T[], keyOf: (item: T) => string | null): Map<string | null, T[]> {
  const out = new Map<string | null, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    let list = out.get(key);
    if (!list) out.set(key, (list = []));
    list.push(item);
  }
  return out;
}
