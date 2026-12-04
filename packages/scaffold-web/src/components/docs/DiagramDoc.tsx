import {
  DiagramEditor,
  DiagramViewer,
  fragmentOfSelection,
  selectionOfFragment,
  type DiagramDocument,
  type DiagramEditorHandle,
  type DiagramEnv,
  type DiagramSaver,
  type DiagramSelection,
} from "@scaffold/diagram-web";
import { useEffect, useMemo, useState, type Ref } from "react";
import { api, ApiError, AuthRequired, type DocPage } from "../../api";
import { followLink, linkHref } from "../../links";
import { Markdown } from "../../util";

/**
 * What the canvas uses from the app: its markdown, the link table and the API's link descriptions,
 * and the editor's link picker searching tasks and docs. Only a 400 (a link the server refused) is
 * retried link by link; a 401 asks the person to sign in.
 */
function diagramEnv(onAuthRequired: () => void): DiagramEnv {
  return {
    renderMarkdown: (text) => <Markdown text={text} />,
    links: {
      describe: (uris) => api.describeLinks(uris),
      refusedLinks: (e) => e instanceof ApiError && e.code === "VALIDATION",
      onError: (e) => e instanceof AuthRequired && onAuthRequired(),
      href: linkHref,
      follow: followLink,
      search: async (query) => {
        const [tasks, docs] = await Promise.all([api.queryTasks({ text: query, limit: 6 }), api.searchDocs(query, 6)]);
        return [
          ...tasks.tasks.map((t) => ({ uri: `task://${t.ref}`, title: `${t.ref} ${t.title}`, kind: "task" })),
          ...docs.results.map((d) => ({ uri: d.uri, title: d.title, kind: d.kind })),
        ];
      },
    },
  };
}

/**
 * How the editor saves: the diagram ops route, and the doc re-read after a conflict. A refusal from
 * the server (signed out, an op it rejects: any API error but a server error) stops saving until the
 * person tries again; a network or server error is retried. Edits that couldn't be saved when the
 * editor went away (the person left the doc) are reported, not dropped silently.
 */
function diagramSaver(docId: string, onAuthRequired: () => void): DiagramSaver {
  const stored = (d: DocPage) => ({ document: d.document as DiagramDocument, version: d.version });
  return {
    save: (ops, version) => api.applyDiagramOps(docId, ops, version).then((r) => ({ document: r.document, version: r.version })),
    load: () => api.doc(docId).then(stored),
    isConflict: (e) => e instanceof ApiError && e.code === "CONFLICT",
    isRefused: (e) => e instanceof AuthRequired || (e instanceof ApiError && e.code !== undefined && e.code !== "INTERNAL"),
    onUnsaved: (problem) => window.alert(`Your last diagram changes weren't saved: ${problem}`),
    describeError: (e) => {
      if (e instanceof AuthRequired) {
        onAuthRequired();
        return "Sign in again to save.";
      }
      if (e instanceof ApiError) return e.hint ? `${e.message} ${e.hint}` : e.message;
      return `Couldn't save: ${e instanceof Error ? e.message : String(e)}`;
    },
  };
}

interface Props {
  docId: string;
  /** The doc's version: the diagram is redrawn only when it changes, not on every live tick. */
  version: number;
  document: DiagramDocument;
  /** Whether the person is editing it (the doc's Edit button) or looking at it. */
  editing: boolean;
  /** The route's `section`: `node=<id>` or `edge=<id>` from a deep link selects and centres that part. */
  section: string | undefined;
  /** Keeps the URL a deep link to what is selected (replaced in place, no history entry per click). */
  onSection: (section: string | undefined) => void;
  onAuthRequired: () => void;
  /** Filled while editing with the editor's `finish`, which the doc's Done button awaits. */
  editorHandle?: Ref<DiagramEditorHandle>;
}

/**
 * A diagram doc in Docs (diagram.md §6): the canvas with its inspector, read-only or, after Edit,
 * the editor, which saves its ops as the person works. Loaded lazily, with React Flow.
 */
export default function DiagramDoc({ docId, version, document, editing, section, onSection, onAuthRequired, editorHandle }: Props) {
  const doc = useMemo(() => document, [docId, version]);
  const stored = useMemo(() => ({ document, version }), [docId, version]);
  const env = useMemo(() => diagramEnv(onAuthRequired), [onAuthRequired]);
  const saver = useMemo(() => diagramSaver(docId, onAuthRequired), [docId, onAuthRequired]);
  const focus = useMemo(() => selectionOfFragment(section), [section]);
  // Counts navigations (each hashchange; a click on the canvas replaces the URL without one), so a
  // link followed again to the node already in the URL centres it again.
  const [navigations, setNavigations] = useState(0);
  useEffect(() => {
    const onHash = () => setNavigations((n) => n + 1);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const select = (sel: DiagramSelection | null) => onSection(fragmentOfSelection(sel) ?? undefined);
  if (editing) return <DiagramEditor key={docId} handle={editorHandle} stored={stored} env={env} saver={saver} focus={focus} focusSeq={navigations} onSelect={select} />;
  return <DiagramViewer doc={doc} env={env} focus={focus} focusSeq={navigations} onSelect={select} />;
}
