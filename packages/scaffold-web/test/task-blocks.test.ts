// DOCS-21: task-list blocks in pages: the placeholder, what a resolved block shows, "Open as a list", the Insert form's text, and the resolve cache.
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { Marked } from "marked";
import { parseDocument } from "yaml";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockDTO } from "../src/api";
import { blockWidgets, buildBlockWidgets } from "../src/components/docs/editor/live/block-widgets";
import { focusField } from "../src/components/docs/editor/live/focus";
import { fenceSource, taskBlocks } from "../src/components/docs/editor/live/task-blocks";
import { clearTaskBlockCache, resolveTaskBlocks } from "../src/task-block-cache";
import { taskBlockMarkdown } from "../src/task-block-markdown";
import { freshBlockId, taskBlockRoute, taskBlockSummary, taskBlockView, tasksBlockBody, tasksBlockText, tasksFence, yamlScalar } from "../src/task-blocks";

const render = (md: string) => new Marked(taskBlockMarkdown).parse(md, { async: false }) as string;
const block = (fields: Record<string, unknown>): BlockDTO => ({ id: null, kind: "tasks", section: null, line: 1, ...fields });
const task = (ref: string) => ({ ref, title: `Task ${ref}`, status: "Todo", status_category: "todo", assignees: [], priority: null });

describe("the tasks fence's placeholder", () => {
  it("holds the whole fence and shows the YAML as code until the list is drawn", () => {
    const html = render("Intro\n\n```tasks\nspace: DOCS\nstatus: [todo]\n```\n");
    expect(html).toContain('data-tasks="```tasks\nspace: DOCS\nstatus: [todo]\n```"');
    expect(html).toContain("<pre><code>space: DOCS\nstatus: [todo]</code></pre>");
  });

  it("escapes the source and leaves other fences alone", () => {
    expect(render('```tasks extra\ntitle: "<b>"\n```')).toContain('data-tasks="```tasks\ntitle: &quot;&lt;b&gt;&quot;\n```"');
    expect(render("```ts\nconst x = 1\n```")).not.toContain("data-tasks");
    expect(render("```taskset\nx\n```")).not.toContain("data-tasks");
  });
});

describe("taskBlockView and its summary", () => {
  it("reads a resolved filter block", () => {
    const view = taskBlockView(block({ title: "UI", filter: { space: "DOCS" }, total: 31, tasks: [task("DOCS-1"), task("DOCS-2")], more: true }));
    expect(view).toMatchObject({ title: "UI", filter: { space: "DOCS" }, total: 31, missing: [] });
    expect(taskBlockSummary(view)).toBe("Showing 2 of 31 tasks");
  });

  it("counts missing refs, and says one task", () => {
    expect(taskBlockSummary(taskBlockView(block({ ids: ["DOCS-1", "DOCS-9"], total: 1, tasks: [task("DOCS-1")], missing: ["DOCS-9"] })))).toBe("1 task, 1 missing");
  });

  it("shows the error with its hint, and Tasker missing", () => {
    const failed = taskBlockView(block({ error: { code: "NOT_FOUND", message: "No space NOPE.", hint: "Valid spaces: DOCS." } }));
    expect(failed.problem).toEqual({ message: "No space NOPE.", hint: "Valid spaces: DOCS." });
    expect(taskBlockSummary(failed)).toBe("No space NOPE. Valid spaces: DOCS.");
    expect(taskBlockView(block({ unavailable: "Tasker isn't loaded" })).problem?.message).toBe("Can't list these tasks: Tasker isn't loaded.");
  });
});

describe("taskBlockRoute", () => {
  it("opens a space's filtered list", () => {
    expect(taskBlockRoute({ space: "DOCS", list: "Pages", status: ["todo", "review"], tags: ["ui"], assignee: "me", priority: ["high"], include_closed: true, limit: 5 })).toMatchObject({
      view: "space",
      space: "DOCS",
      list: "Pages",
      mode: "list",
      filters: { status: ["todo", "review"], tags: ["ui"], assignee: "me", priority: ["high"], closed: true, ready: false },
    });
  });

  it("opens every space's list without a space, open tasks only by default", () => {
    expect(taskBlockRoute({ tags: ["ui"] })).toMatchObject({ view: "all", space: undefined, filters: { tags: ["ui"], closed: false } });
  });

  it("takes the space's key from the refs listed, as a block may name its space by name or id", () => {
    expect(taskBlockRoute({ space: "Documentation" }, [task("DOCS-4")])).toMatchObject({ view: "space", space: "DOCS" });
    expect(taskBlockRoute({ space: "spc_1abc" }, [task("DOCS-4")])).toMatchObject({ space: "DOCS" });
    // Nothing listed: only a value written as a key is one.
    expect(taskBlockRoute({ space: "Documentation" })).toBeNull();
    expect(taskBlockRoute({ space: "docs" })).toBeNull();
  });

  it("has none for what the board can't show", () => {
    expect(taskBlockRoute({ space: "DOCS", status: "todo" })).toBeNull(); // the server refuses a bare scalar
    expect(taskBlockRoute(undefined)).toBeNull();
    expect(taskBlockRoute({ view: "Mine" })).toBeNull();
    expect(taskBlockRoute({ space: "DOCS", fields: { Area: "UI" } })).toBeNull();
    expect(taskBlockRoute({ list: "Pages" })).toBeNull();
    expect(taskBlockRoute({ space: "DOCS", status: [1] })).toBeNull();
  });
});

describe("the Insert form's text", () => {
  it("writes a filter as YAML that reads back the same", () => {
    const body = tasksBlockBody({ kind: "filter", title: "Open UI: now", space: "DOCS", list: "Pages & KB", status: ["To do", "review"], tags: ["ui"], assignee: "me", priority: [], includeClosed: true }, "open-ui");
    expect(body.split("\n")[0]).toBe("id: open-ui");
    expect(parseDocument(body).toJS()).toEqual({ id: "open-ui", title: "Open UI: now", space: "DOCS", list: "Pages & KB", status: ["To do", "review"], tags: ["ui"], assignee: "me", include_closed: true });
    expect(body).toContain("tags: [ui]");
  });

  it("writes picked refs", () => {
    expect(tasksBlockBody({ kind: "ids", ids: ["docs-1", "DOCS-2"] }, "tasks")).toBe("id: tasks\nids: [DOCS-1, DOCS-2]");
  });

  it("quotes what YAML would read as something else", () => {
    for (const s of ["yes", "null", "12", "a: b", "#tag", "[x]", "trailing ", "it's"]) expect(parseDocument(`k: ${yamlScalar(s)}`).toJS()).toEqual({ k: s });
    expect(yamlScalar("Pages")).toBe("Pages");
  });

  it("gives the block an id no block on the page uses", () => {
    expect(freshBlockId("", "Open UI work!")).toBe("open-ui-work");
    expect(freshBlockId("```tasks\nid: tasks\n```\n```tasks\nid: tasks-2\n```")).toBe("tasks-3");
    expect(tasksBlockText({ kind: "ids", ids: ["A-1"] }, "")).toBe(tasksFence("id: tasks\nids: [A-1]"));
  });
});

describe("resolveTaskBlocks", () => {
  beforeEach(clearTaskBlockCache);
  const answer = (sources: { source: string }[]) => ({ blocks: sources.map((s) => block({ filter: {}, total: s.source.length, tasks: [] })) });

  it("reads the blocks not yet read at this generation in one request", async () => {
    const resolve = vi.fn(async (blocks: { kind: string; source: string }[]) => answer(blocks));
    const [a, b] = await resolveTaskBlocks(["aa", "bbb"], 1, resolve);
    expect([a!.total, b!.total]).toEqual([2, 3]);
    await resolveTaskBlocks(["aa", "bbb", "cccc"], 1, resolve);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve.mock.calls[1]![0]).toEqual([{ kind: "tasks", source: "cccc" }]);
    await resolveTaskBlocks(["aa"], 2, resolve);
    expect(resolve).toHaveBeenCalledTimes(3);
  });

  it("never evicts a block it is about to return when the cache is full", async () => {
    const resolve = vi.fn(async (blocks: { kind: string; source: string }[]) => answer(blocks));
    await resolveTaskBlocks(["kept"], 1, resolve);
    await resolveTaskBlocks(Array.from({ length: 200 }, (_, i) => `draft ${i}`), 1, resolve);
    const [kept, fresh] = await resolveTaskBlocks(["kept", "new"], 1, resolve);
    expect([kept!.total, fresh!.total]).toEqual([4, 3]);
  });

  it("turns a failed request into each block's problem, and doesn't keep it", async () => {
    const resolve = vi.fn().mockRejectedValueOnce(new Error("offline")).mockImplementation(async (blocks: { source: string }[]) => answer(blocks));
    const [failed] = await resolveTaskBlocks(["aa"], 1, resolve);
    expect(failed!.problem?.message).toBe("Couldn't load these tasks: offline");
    const [again] = await resolveTaskBlocks(["aa"], 1, resolve);
    expect(again!.total).toBe(2);
  });
});

describe("the live preview's tasks blocks", () => {
  function stateOf(doc: string, cursor: number) {
    const state = EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [markdown({ base: markdownLanguage }), focusField.init(() => true), blockWidgets.of(taskBlocks)] });
    ensureSyntaxTree(state, doc.length, 5000);
    return state;
  }
  const widgets = (state: EditorState) => {
    const out: { from: number; to: number; name: string }[] = [];
    buildBlockWidgets(state).between(0, state.doc.length, (from, to, d) => void out.push({ from, to, name: d.spec.widget.constructor.name }));
    return out;
  };
  const doc = "Intro\n\n```tasks\nspace: DOCS\n```\n\n```ts\nx\n```\n";

  it("draws a tasks fence as its list off the cursor, other fences as code", () => {
    expect(widgets(stateOf(doc, 0))).toEqual([{ from: 7, to: 31, name: "MarkdownWidget" }]);
  });

  it("shows the YAML with the status line under it while the cursor is in it", () => {
    expect(widgets(stateOf(doc, doc.indexOf("DOCS")))).toEqual([{ from: 31, to: 31, name: "TaskStatusWidget" }]);
  });

  it("reads the fence without a quote's markers", () => {
    const quoted = "> ```tasks\n> space: DOCS\n> tags: [ui]\n> ```\n";
    const state = stateOf(quoted, 0);
    let source = "";
    syntaxTree(state).iterate({ enter: (n) => void (n.name === "FencedCode" && (source = fenceSource(state, n.node))) });
    expect(source).toBe(tasksFence("space: DOCS\ntags: [ui]"));
  });
});
