import type { MarkedExtension, Tokens } from "marked";
import { isTasksInfo, TASKS_ATTR, tasksFence } from "./task-blocks";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * A ```` ```tasks ```` fence (docs.md §10.5) becomes a placeholder `<div data-tasks>` holding the
 * block's whole fence, with its YAML shown as code until `useTaskBlocks` draws the list in it, so the
 * page reads sensibly before anything loads (and where nothing does). Other fences stay code.
 */
export const taskBlockMarkdown: MarkedExtension = {
  renderer: {
    code(token: Tokens.Code) {
      if (token.codeBlockStyle === "indented" || !isTasksInfo(token.lang)) return false;
      return `<div class="task-block-host" ${TASKS_ATTR}="${escape(tasksFence(token.text))}"><pre><code>${escape(token.text)}</code></pre></div>\n`;
    },
  },
};
