import type { EditorState } from "@codemirror/state";
import { Decoration } from "@codemirror/view";

/** Hides a syntax mark (`**`, `#`, a link's target) off the cursor line. */
export const hidden = Decoration.replace({});

/** `to`, moved past the one space that follows a mark (a heading's `# `, a quote's `> `) when there is one. */
export const pastSpace = (state: EditorState, to: number) => (state.sliceDoc(to, to + 1) === " " ? to + 1 : to);
