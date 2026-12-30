import { lazy, Suspense, useMemo, useRef, useState, type RefObject } from "react";
import { AuthRequired } from "../../../api";
import { rememberAsset } from "../../../hooks/useAssetEmbeds";
import type { DraftSession } from "./drafts";
import { EditorLoadBoundary } from "./EditorLoadBoundary";
import type { EditorHandle } from "./editor-mode";

// CodeMirror and the live preview load with the editor, not with the app (DOCS-16).
const loadEditor = () => import("./LiveEditor");

interface Props {
  /** The draft being edited: its content is the editor's text, and files added here upload through it. */
  session: DraftSession;
  /** Live preview or the plain markdown (DocEditor's switch). */
  mode?: "live" | "source";
  /** An upload's request found the sign-in expired. */
  onAuthRequired: () => void;
  /** Filled with the loaded editor's handle, for the page editor's Insert (null while it loads). */
  handle?: RefObject<EditorHandle | null>;
}

/**
 * The page's markdown, in the lazily loaded CodeMirror editor (LiveEditor). Pasting or dropping
 * files (a screenshot, a video) uploads them: a placeholder goes in at the cursor at once (in place
 * of the selection when pasting) and becomes `![name](asset://...)` when the upload is done, or
 * goes away if it fails (the upload list says why). "Add a file" above it does the same with a
 * file picker. The uploads belong to the draft (DraftSession.addFiles), so they finish into it
 * even if the editor is left meanwhile.
 */
export function MarkdownInput({ session, mode = "live", onAuthRequired, handle: outer }: Props) {
  const own = useRef<EditorHandle | null>(null);
  const handle = outer ?? own;
  // A failed import stays failed in its lazy(), so trying again takes a new one.
  const [attempt, setAttempt] = useState(0);
  const LiveEditor = useMemo(() => lazy(loadEditor), [attempt]);
  return (
    <>
      <div className="doc-editor-hint muted small">
        Markdown. Paste or drop a screenshot, or{" "}
        <label className="link small">
          add a file
          <input
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              if (!files.length) return;
              if (handle.current) handle.current.addFiles(files);
              else {
                // The editor is still loading: the files go at the end of the page.
                const end = session.draft.content.length;
                for (const sent of session.addFiles(files, end, end).uploads) sent.then(rememberAsset, (err) => err instanceof AuthRequired && onAuthRequired());
              }
              e.target.value = "";
            }}
          />
        </label>
        . Ctrl+click a link to open it.
      </div>
      <EditorLoadBoundary session={session} onRetry={() => setAttempt((n) => n + 1)}>
        <Suspense fallback={<div className="doc-editor-cm muted doc-loading">Loading the editor…</div>}>
          <LiveEditor session={session} mode={mode} handle={handle} onAuthRequired={onAuthRequired} />
        </Suspense>
      </EditorLoadBoundary>
    </>
  );
}
