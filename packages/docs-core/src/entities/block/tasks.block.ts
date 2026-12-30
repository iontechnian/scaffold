import { invalid } from "@scaffold/platform-core";
import { isAlias, isMap, isScalar, isSeq, parseAllDocuments, visit } from "yaml";
import { blockError, type BlockError, type BlockKind, type BlockReadContext, type ParsedBlock, type ResolvedBlock } from "./block-kind.js";
import type { TaskListQuery, TaskListResult } from "./task-list.port.js";

/** How many tasks a block lists when it sets no `limit` (docs/suite/docs.md §10.1). */
export const DEFAULT_TASK_LIMIT = 20;
/** The most refs an `ids` block holds. */
export const MAX_TASK_IDS = 200;
/** The most tasks `get_doc` lists per block, whatever the block's `limit` (§10.3). */
export const GET_DOC_TASKS = 20;
/** Keys that belong to the block rather than to its filter. */
const PRESENTATION_KEYS = ["title", "id"] as const;
/** A block id: a slug, so it never looks like a `doc_` id (§10.1). */
const BLOCK_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TASK_REF = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

/** What `parse` keeps of a tasks block. */
interface TasksData {
  title?: string;
  filter?: Record<string, unknown>;
  ids?: string[];
}

const SYNTAX_HINT =
  "Write a YAML mapping of query_tasks filter keys (space, list, folder, status, tags, assignee, priority, parent, text, view, fields, ready_only, include_closed, due_before, updated_since, sort, limit), or `ids: [KEY-1, KEY-2]`, plus optional `title` and `id`.";

/**
 * The `tasks` block kind (docs/suite/docs.md §10, decisions.md D100): a ```` ```tasks ```` fence
 * holding a YAML mapping, either a filter with `query_tasks`' keys (`view` included) or `ids`, refs
 * listed in order, plus `title` and `id`. Docs owns it; Tasker answers it through `DocsNeeds.taskList`
 * (`TaskListPort`), run as the reader. Without the port its blocks are kept as text, not checked,
 * and read as `unavailable`.
 */
export const tasksBlockKind: BlockKind = {
  name: "tasks",
  match: { fence: "tasks" },
  description:
    "A live list of tasks: a ```tasks fence holding YAML, either query_tasks filter keys (space, list, folder, status, tags, assignee, priority, parent, text, view, fields, ready_only, include_closed, due_before, updated_since, sort, limit: default 20, at most 200) or `ids: [KEY-1, KEY-2]` (not both), plus optional `title` (a caption) and `id` (a slug, for #block=<id> links). get_doc shows the tasks it lists, as the reader sees them.",
  parse(source) {
    const read = readMapping(source.body);
    if ("error" in read) return { ...source, id: null, error: read.error };
    const map = read.map;
    const rawId = map.id;
    const id = typeof rawId === "string" && BLOCK_ID.test(rawId) ? rawId : null;
    const fail = (message: string, hint = SYNTAX_HINT): ParsedBlock => ({ ...source, id, error: { code: "VALIDATION", message, hint } });
    if (rawId !== undefined && id === null) return fail(`Its id ${JSON.stringify(rawId)} isn't a slug.`, "Give the block an id of lowercase letters, digits and hyphens, e.g. `id: editor-work`.");
    if (map.title !== undefined && (typeof map.title !== "string" || !map.title.trim())) return fail("Its `title` isn't text.", "Write `title: Some caption`, or leave it out.");
    const title = map.title as string | undefined;
    const rest = Object.fromEntries(Object.entries(map).filter(([k]) => !(PRESENTATION_KEYS as readonly string[]).includes(k)));
    let data: TasksData;
    if ("ids" in rest) {
      const others = Object.keys(rest).filter((k) => k !== "ids");
      if (others.length) return fail(`It mixes \`ids\` with filter keys (${others.join(", ")}).`, "List tasks either by `ids` or by a filter, not both: put the filter in its own tasks block.");
      const ids = rest.ids;
      if (!Array.isArray(ids) || !ids.length || ids.some((r) => typeof r !== "string" || !TASK_REF.test(r.trim()))) {
        return fail("Its `ids` isn't a list of task refs.", "Write `ids: [DOCS-12, DOCS-14]`: task refs, KEY-NUMBER.");
      }
      if (ids.length > MAX_TASK_IDS) return fail(`Its \`ids\` lists ${ids.length} tasks; a block lists at most ${MAX_TASK_IDS}.`, "Split the refs over several blocks, or list them with a filter.");
      data = { ...(title !== undefined ? { title } : {}), ids: (ids as string[]).map((r) => r.trim().toUpperCase()) };
    } else {
      data = { ...(title !== undefined ? { title } : {}), filter: rest };
    }
    return { ...source, id, fields: fieldsOf(data), data };
  },
  validate(block, context) {
    if (!context.taskList) return; // Tasker isn't loaded: kept as text, not checked
    checkFilter(block.data as TasksData, context.taskList.filterKeys, (f) => context.taskList!.check(f));
  },
  async resolve(blocks, context) {
    return Promise.all(blocks.map((b) => resolveOne(b, context)));
  },
  describe(block) {
    const data = block.data as TasksData | undefined;
    const c = block.content;
    const what = data ? describeData(data) : "";
    const head = `tasks${data?.title ? ` "${data.title}"` : ""}${what ? `: ${what}` : ""}`;
    if (!c) return head;
    if (typeof c.unavailable === "string") return `${head}: ${c.unavailable}`;
    const total = c.total as number;
    const missing = (c.missing as string[] | undefined)?.length;
    return `${head}: ${total} ${total === 1 ? "task" : "tasks"}${missing ? ` (${missing} missing)` : ""}`;
  },
};

/** The YAML body as one mapping of plain values: anchors, aliases, tags and multiple documents refused. */
function readMapping(body: string): { map: Record<string, unknown> } | { error: BlockError } {
  const bad = (message: string, hint = SYNTAX_HINT) => ({ error: { code: "VALIDATION", message, hint } });
  let docs;
  try {
    docs = parseAllDocuments(body, { prettyErrors: false });
  } catch (e) {
    return bad(`Its YAML doesn't parse: ${blockError(e).message}`);
  }
  if (!Array.isArray(docs)) return bad("Its YAML doesn't parse.");
  if (docs.length > 1) return bad("It holds more than one YAML document.", "Write one mapping, without `---` separators.");
  const doc = docs[0];
  if (!doc || doc.contents === null) return bad("It's empty.");
  if (doc.errors.length) return bad(`Its YAML doesn't parse: ${doc.errors[0]!.message.split("\n")[0]}`);
  let refused: string | null = null;
  visit(doc, {
    Alias() {
      refused = "an alias";
      return visit.BREAK;
    },
    Node(_, node) {
      if ((isScalar(node) || isMap(node) || isSeq(node)) && node.anchor) refused = "an anchor";
      else if ((isScalar(node) || isMap(node) || isSeq(node)) && node.tag) refused = "a tag";
      return refused ? visit.BREAK : undefined;
    },
  });
  if (refused) return bad(`Its YAML uses ${refused}.`, "Write plain values: no anchors (&), aliases (*) or tags (!).");
  if (!isMap(doc.contents) || isAlias(doc.contents)) return bad("Its body isn't a mapping of keys to values.");
  const map = doc.toJS() as Record<string, unknown>;
  if (map === null || typeof map !== "object" || Array.isArray(map)) return bad("Its body isn't a mapping of keys to values.");
  return { map };
}

/** What `get_doc` shows of a block before (or without) resolving it. */
function fieldsOf(data: TasksData): Record<string, unknown> {
  return { ...(data.title !== undefined ? { title: data.title } : {}), ...(data.ids ? { ids: data.ids } : { filter: data.filter }) };
}

/** Unknown keys and bad values: VALIDATION naming the key, with the valid keys as the hint. */
function checkFilter(data: TasksData, filterKeys: readonly string[], check: (filter: Record<string, unknown>) => void): void {
  if (!data.filter) return;
  const unknown = Object.keys(data.filter).filter((k) => !filterKeys.includes(k));
  if (unknown.length) {
    throw invalid(
      `Unknown ${unknown.length === 1 ? "key" : "keys"} ${unknown.map((k) => `"${k}"`).join(", ")}.`,
      `Valid keys: ${[...filterKeys, "ids", ...PRESENTATION_KEYS].join(", ")}.`,
    );
  }
  check(data.filter);
}

/** One block's tasks as the reader sees them, or its error in place. */
async function resolveOne(block: ParsedBlock, context: BlockReadContext): Promise<ResolvedBlock> {
  const data = block.data as TasksData;
  const base = fieldsOf(data);
  const port = context.taskList;
  if (!port) return { ...block, content: { ...base, unavailable: "Tasker isn't loaded" } };
  try {
    checkFilter(data, port.filterKeys, (f) => port.check(f));
    const limit = data.ids ? data.ids.length : typeof data.filter!.limit === "number" ? data.filter!.limit : DEFAULT_TASK_LIMIT;
    const shown = Math.min(limit, context.maxTasks ?? limit);
    const query: TaskListQuery = data.ids ? { ids: data.ids } : { filter: data.filter!, limit: shown };
    const result: TaskListResult = await port.list(query);
    const tasks = result.tasks.slice(0, shown);
    const more = result.total > tasks.length;
    return {
      ...block,
      content: {
        ...base,
        total: result.total,
        tasks,
        ...(more
          ? {
              more: true,
              hint: data.ids
                ? `Showing ${tasks.length} of ${result.total}; read the others with get_task.`
                : `Showing ${tasks.length} of ${result.total}; run query_tasks with the same filter for the rest.`,
            }
          : {}),
        ...(result.missing?.length ? { missing: result.missing } : {}),
      },
    };
  } catch (error) {
    return { ...block, error: blockError(error) };
  }
}

/** "space DOCS, status todo|in_progress" or "DOCS-12, DOCS-14": the outline's form of what it lists. */
function describeData(data: TasksData): string {
  if (data.ids) return data.ids.join(", ");
  return Object.entries(data.filter ?? {})
    .map(([k, v]) => `${k} ${describeValue(v)}`)
    .join(", ");
}

function describeValue(v: unknown): string {
  if (Array.isArray(v)) return v.map(describeValue).join("|");
  if (v !== null && typeof v === "object") return Object.entries(v).map(([k, x]) => `${k}=${describeValue(x)}`).join(" ");
  return String(v);
}
