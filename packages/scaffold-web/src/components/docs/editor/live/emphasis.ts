import { Decoration } from "@codemirror/view";
import type { NodeDecorator, NodeDecorators } from "./decorator";
import { hidden } from "./hide";

const styled = (cls: string): NodeDecorator => (node, cx) => {
  if (node.to > node.from) cx.add(Decoration.mark({ class: cls }).range(node.from, node.to));
};

const hideMark: NodeDecorator = (node, cx) => {
  if (!cx.revealed(node.from, node.to)) cx.add(hidden.range(node.from, node.to));
};

/** Bold, italic, strikethrough and inline code: styled always, their marks hidden off the cursor line. */
export const emphasis: NodeDecorators = {
  Emphasis: styled("cm-md-em"),
  StrongEmphasis: styled("cm-md-strong"),
  Strikethrough: styled("cm-md-strike"),
  InlineCode: styled("cm-md-code"),
  EmphasisMark: hideMark,
  StrikethroughMark: hideMark,
  // A fenced block's backticks are code-blocks.ts's.
  CodeMark: (node, cx) => (node.node.parent?.name === "InlineCode" ? hideMark(node, cx) : undefined),
};
