import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { AuthRequired } from "../../../api";
import { rememberAsset } from "../../../hooks/useAssetEmbeds";
import { blockInsertion } from "./block-insert";
import type { DraftSession } from "./drafts";
import type { EditorHandle } from "./editor-mode";
import { fileInput } from "./live/file-input";
import { focusField } from "./live/focus";
import { markdownHighlight } from "./live/highlight";
import { livePreview } from "./live/live-preview";
import { textChange } from "./live/text-change";

interface Props {
  session: DraftSession;
  /** Live preview, or the plain markdown. */
  mode: "live" | "source";
  /** Filled in with what the file picker outside the editor calls. */
  handle: RefObject<EditorHandle | null>;
  onAuthRequired: () => void;
}

/** Marks a change that came from the draft, so it isn't written back to it. */
const fromDraft = Annotation.define<boolean>();

/**
 * The page's markdown in CodeMirror 6 (DOCS-16), loaded lazily by MarkdownInput so CodeMirror
 * stays out of the main bundle. The draft (drafts.ts) stays the one source of the text: typing
 * writes to it, and its own changes (an upload's placeholder becoming the asset's link, loading
 * someone else's version) come back in as the smallest change. CodeMirror edits the text, never
 * re-serializes it, so the page keeps its bytes (D42 (1), D98).
 */
export default function LiveEditor({ session, mode, handle, onAuthRequired }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const preview = useRef(new Compartment());
  const undo = useRef(new Compartment());
  const authRequired = useRef(onAuthRequired);
  authRequired.current = onAuthRequired;

  useLayoutEffect(() => {
    const add = (files: File[], from: number, to: number) => {
      const r = session.addFiles(files, from, to);
      v.dispatch({ selection: { anchor: r.cursor }, scrollIntoView: true });
      v.focus();
      for (const sent of r.uploads) sent.then(rememberAsset, (e) => e instanceof AuthRequired && authRequired.current());
    };
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: session.draft.content,
        extensions: [
          undo.current.of(history()),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown({ base: markdownLanguage }),
          markdownHighlight,
          EditorView.lineWrapping,
          placeholder("Write the page here."),
          EditorView.contentAttributes.of({ "aria-label": "Page content (markdown)", spellcheck: "true" }),
          focusField,
          preview.current.of(mode === "live" ? livePreview() : []),
          fileInput(add),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || u.transactions.some((tr) => tr.annotation(fromDraft))) return;
            const content = u.state.doc.toString();
            session.update((d) => ({ ...d, content }));
          }),
        ],
      }),
    });
    view.current = v;
    handle.current = {
      addFiles: (files) => {
        const { from, to } = v.state.selection.main;
        add(files, from, to);
      },
      insertBlock: (markdown) => {
        const r = blockInsertion(v.state.doc.toString(), v.state.selection.main.head, markdown);
        v.dispatch({ changes: { from: r.from, to: r.to, insert: r.insert }, selection: { anchor: r.cursor }, scrollIntoView: true, userEvent: "input" });
        v.focus();
      },
    };
    let base = session.draft.base;
    const unsubscribe = session.subscribe(() => {
      const current = v.state.doc.toString();
      const { content: next, base: nextBase } = session.draft;
      const rebased = nextBase !== base;
      base = nextBase;
      if (next === current) return;
      // Not undoable: undo must never bring back text the draft replaced (an upload's placeholder,
      // the version before someone else's save), which a save would then write over theirs.
      v.dispatch({ changes: textChange(current, next), annotations: [fromDraft.of(true), Transaction.addToHistory.of(false)] });
      // A new starting point (a newer version, "Load their version"): the edits before it can't be undone either.
      if (rebased) {
        v.dispatch({ effects: undo.current.reconfigure([]) });
        v.dispatch({ effects: undo.current.reconfigure(history()) });
      }
    });
    return () => {
      unsubscribe();
      handle.current = null;
      view.current = null;
      v.destroy();
    };
  }, [session]);

  useEffect(() => {
    view.current?.dispatch({ effects: preview.current.reconfigure(mode === "live" ? livePreview() : []) });
  }, [mode]);

  return <div ref={host} className={`doc-editor-cm mode-${mode}`} />;
}
