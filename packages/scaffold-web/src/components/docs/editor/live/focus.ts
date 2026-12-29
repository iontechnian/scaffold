import { StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const setFocused = StateEffect.define<boolean>();

/**
 * Whether the editor has focus, kept in the state so decorations built from the state alone (the
 * block widgets' field) can tell: an editor that isn't focused reveals no line's syntax.
 */
export const focusField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) value = e.value;
    return value;
  },
  provide: () => EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
});

/** Whether a transaction changed the focus. */
export const changesFocus = (effects: readonly StateEffect<unknown>[]) => effects.some((e) => e.is(setFocused));
