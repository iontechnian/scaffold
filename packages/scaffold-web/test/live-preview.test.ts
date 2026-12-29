import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { blockWidgets, buildBlockWidgets } from "../src/components/docs/editor/live/block-widgets";
import { toggleTask } from "../src/components/docs/editor/live/checkbox-widget";
import { embedBlocks } from "../src/components/docs/editor/live/embeds";
import { focusField } from "../src/components/docs/editor/live/focus";
import { buildInlineDecorations } from "../src/components/docs/editor/live/inline-decorations";
import { liveDecorators } from "../src/components/docs/editor/live/live-preview";
import { tableBlocks } from "../src/components/docs/editor/live/tables";

/** A focused editor's state on `doc`, the cursor at `cursor` (a position, or the text it sits before). */
function stateOf(doc: string, cursor: number | string, focused = true) {
  const head = typeof cursor === "number" ? cursor : doc.indexOf(cursor);
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(head),
    extensions: [markdown({ base: markdownLanguage }), focusField.init(() => focused), blockWidgets.of(tableBlocks), blockWidgets.of(embedBlocks)],
  });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

/** The text each replace decoration hides or draws over, and the classes of line and mark decorations. */
function describeDecorations(state: EditorState, set: DecorationSet) {
  const hidden: string[] = [];
  const classes: string[] = [];
  const widgets: string[] = [];
  set.between(0, state.doc.length, (from, to, deco) => {
    const spec = deco.spec as { widget?: { constructor: { name: string } }; class?: string };
    if (spec.class) classes.push(spec.class);
    else if (spec.widget) widgets.push(`${spec.widget.constructor.name}:${state.sliceDoc(from, to)}`);
    else if (to > from) hidden.push(state.sliceDoc(from, to));
  });
  return { hidden, classes, widgets };
}

const inline = (state: EditorState) => describeDecorations(state, buildInlineDecorations(state, [{ from: 0, to: state.doc.length }], liveDecorators));

describe("live preview", () => {
  const doc = "# Title\n\nSome **bold** and *it* with [a link](task://WEB-1).\n\nlast line";

  it("hides syntax marks off the cursor line and styles what they mark", () => {
    const d = inline(stateOf(doc, "last line"));
    expect(d.hidden).toEqual(["# ", "**", "**", "*", "*", "[", "](task://WEB-1)"]);
    expect(d.classes).toEqual(expect.arrayContaining(["cm-md-h cm-md-h1", "cm-md-strong", "cm-md-em", "cm-md-link"]));
  });

  it("shows the raw syntax on the line the cursor is in, and only there", () => {
    const d = inline(stateOf(doc, "bold"));
    expect(d.hidden).toEqual(["# "]);
    expect(inline(stateOf(doc, "Title")).hidden).not.toContain("# ");
  });

  it("leaves bracketed text that names no reference as text, and draws reference links whose definition exists", () => {
    const page = "Status: [WIP] draft, see [1] and [the docs][Docs] or [Docs].\n\n[docs]: https://example.com\n\nend";
    const d = inline(stateOf(page, "end"));
    expect(d.hidden).toEqual(["[", "][Docs]", "[", "]"]);
    expect(d.classes.filter((c) => c === "cm-md-link")).toHaveLength(2);
  });

  it("reveals nothing while the editor isn't focused", () => {
    expect(inline(stateOf(doc, "bold", false)).hidden).toContain("**");
  });

  it("draws bullets and task checkboxes, and ticks a task by editing its marker", () => {
    const list = "- one\n- [ ] open\n- [x] done\n\nend";
    const d = inline(stateOf(list, "end"));
    expect(d.widgets).toEqual(["BulletWidget:-", "CheckboxWidget:[ ]", "CheckboxWidget:[x]"]);
    expect(d.hidden).toEqual(["- ", "- "]);
    expect(d.classes).toContain("cm-md-done");
    const at = list.indexOf("[ ]");
    const ticked = stateOf(list, 0).update({ changes: toggleTask(at, false) }).state.doc.toString();
    expect(ticked).toContain("- [x] open");
  });

  it("empties a fenced code block's fences off the cursor, and shows both with the cursor anywhere in it", () => {
    const code = "```ts\nconst a = 1;\n```\n\nend";
    expect(inline(stateOf(code, "end")).hidden).toEqual(["```ts", "```"]);
    expect(inline(stateOf(code, "const")).hidden).toEqual([]);
  });

  it("draws a table and an image on its own line as blocks while the cursor is outside them", () => {
    const page = "| a | b |\n| - | - |\n| 1 | 2 |\n\n![shot](asset://ast_1)\n\nText with ![inline](asset://ast_2) image.\n\nend";
    const blocks = describeDecorations(stateOf(page, "end"), buildBlockWidgets(stateOf(page, "end")));
    expect(blocks.widgets).toEqual(["MarkdownWidget:| a | b |\n| - | - |\n| 1 | 2 |", "MarkdownWidget:![shot](asset://ast_1)"]);
    expect(describeDecorations(stateOf(page, "| 1"), buildBlockWidgets(stateOf(page, "| 1"))).widgets).toEqual(["MarkdownWidget:![shot](asset://ast_1)"]);
    expect(inline(stateOf(page, "end")).widgets).toEqual(["MarkdownWidget:![inline](asset://ast_2)"]);
  });
});
