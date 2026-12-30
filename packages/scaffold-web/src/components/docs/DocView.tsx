import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { DiagramDocument, DiagramEditorHandle } from "@scaffold/diagram-web";
import { api, AuthRequired, type DocPage } from "../../api";
import type { Route } from "../../route";
import { ownedDiagrams, ownerRoute } from "../../diagram-blocks";
import { timeAgo } from "../../util";
import { AssetView } from "./AssetView";
import type { DocActions } from "./doc-actions";
import { DocHeaderActions } from "./DocHeaderActions";
import { DocEditor } from "./editor/DocEditor";
import { draftFor, hasWork } from "./editor/drafts";
import { MarkdownPage } from "./MarkdownPage";
import { UnusedDiagrams } from "./UnusedDiagrams";

// The canvas brings React Flow (and, for unplaced nodes, ELK): loaded only when a diagram is opened.
const DiagramDoc = lazy(() => import("./DiagramDoc"));

interface Props {
  route: Route;
  /** Corrects the route in place, e.g. a doc opened by id shown by its collection and slug. */
  replaceRoute: (patch: Partial<Route>) => void;
  tick: number;
  onAuthRequired: () => void;
  /** Archive, restore and delete (DOCS-14); without it the header offers none. */
  actions?: DocActions;
}

/**
 * One doc: a markdown page rendered (or in the editor), a file doc in the asset viewer, a diagram on
 * its canvas (Edit makes it editable in place), with Archive (or Restore and Delete) in its header; reloaded on every live tick. A page left with unsaved
 * edits opens in the editor again.
 */
export function DocView({ route, replaceRoute, tick, onAuthRequired, actions }: Props) {
  const [doc, setDoc] = useState<DocPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = route.doc!;
  /** The last doc read and the tick it was read at. */
  const loaded = useRef<{ doc: DocPage; tick: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const diagramEditor = useRef<DiagramEditorHandle | null>(null);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    // A doc opened by id is shown under its collection and slug (replaceRoute below); that route
    // change names the doc already loaded, so it isn't read twice.
    const last = loaded.current;
    if (last && last.tick === tick && last.doc.slug === ref && last.doc.collection === route.collection) return;
    let live = true;
    api.doc(ref, route.collection).then(
      (d) => {
        if (!live) return;
        // A diagram a page owns is part of that page (docs.md §10.4): its link opens the page at it,
        // a #node= or #edge= selected there (DOCS-20).
        const owner = ownerRoute(d, route.section);
        if (owner) return replaceRoute(owner);
        loaded.current = { doc: d, tick };
        setDoc(d);
        setError(null);
        if (hasWork(draftFor(d.id))) setEditing(d.id);
        if (route.collection !== d.collection || ref !== d.slug) replaceRoute({ collection: d.collection, doc: d.slug });
      },
      (e) => live && (e instanceof AuthRequired ? onAuthRequired() : setError(e.hint ? `${e.message} ${e.hint}` : String(e.message ?? e))),
    );
    return () => {
      live = false;
    };
  }, [ref, route.collection, tick]);

  if (error) return <div className="banner error">{error}</div>;
  if (!doc || (doc.slug !== ref && doc.id !== ref)) return <div className="muted doc-loading">Loading…</div>;

  if (editing === doc.id && doc.viewer === "markdown") {
    const saved = (d: DocPage) => {
      loaded.current = { doc: d, tick };
      setDoc(d);
    };
    return (
      <article className="doc-view editing">
        <DocEditor
          key={doc.id}
          latest={doc}
          onSaved={saved}
          onClose={() => setEditing(null)}
          onAuthRequired={onAuthRequired}
        />
      </article>
    );
  }

  const diagram = doc.viewer === "diagram";
  // Done waits for the editor's last save: it goes back to viewing only once every edit is stored
  // (otherwise the editor stays open with the problem in its toolbar), showing what was saved.
  const finishDiagram = async () => {
    const editor = diagramEditor.current;
    if (!editor) return setEditing(null);
    setFinishing(true);
    const saved = await editor.finish().finally(() => setFinishing(false));
    if (!saved) return;
    setDoc((d) => {
      if (!d || d.id !== doc.id || d.version >= saved.version) return d;
      const next = { ...d, document: saved.document, version: saved.version };
      loaded.current = { doc: next, tick };
      return next;
    });
    setEditing(null);
  };
  return (
    <article className={diagram ? "doc-view diagram" : "doc-view"}>
      <header className="doc-head">
        <div className="doc-title-row">
          <h1>{doc.title}</h1>
          {doc.viewer === "markdown" && (
            <button className="btn" onClick={() => setEditing(doc.id)}>
              Edit
            </button>
          )}
          {diagram && doc.document != null && (
            // A diagram is edited in place on its canvas; Done goes back to viewing once its edits are saved.
            <button className={editing === doc.id ? "btn primary" : "btn"} disabled={finishing} onClick={() => (editing === doc.id ? void finishDiagram() : setEditing(doc.id))}>
              {editing === doc.id ? (finishing ? "Saving…" : "Done") : "Edit"}
            </button>
          )}
          {actions && editing !== doc.id && <DocHeaderActions doc={doc} actions={actions} />}
        </div>
        <div className="doc-meta muted small">
          <code title="Link to this page: paste it in a task, comment or page">{doc.uri}</code>
          <span>
            Updated {timeAgo(doc.updated_at)} by {doc.updated_by}
          </span>
          {doc.archived && <span className="doc-archived">archived</span>}
        </div>
      </header>
      {doc.viewer === "markdown" ? (
        <>
          {doc.content ? <MarkdownPage content={doc.content} outline={Array.isArray(doc.outline) ? doc.outline : []} uri={doc.uri} section={route.section} /> : <p className="muted">This page is empty.</p>}
          <UnusedDiagrams key={doc.id} diagrams={ownedDiagrams(doc)} content={doc.content ?? ""} onAuthRequired={onAuthRequired} />
        </>
      ) : doc.viewer === "file" ? (
        doc.asset ? <AssetView asset={doc.asset} /> : <div className="banner error">This file doc's asset no longer exists.</div>
      ) : diagram ? (
        doc.document ? (
          <Suspense fallback={<div className="muted doc-loading">Loading the canvas…</div>}>
            <DiagramDoc
              docId={doc.id}
              version={doc.version}
              document={doc.document as DiagramDocument}
              editing={editing === doc.id}
              section={route.section}
              onSection={(section) => replaceRoute({ section })}
              onAuthRequired={onAuthRequired}
              editorHandle={diagramEditor}
            />
          </Suspense>
        ) : (
          <div className="banner error">{String(doc.content_problem ?? "This diagram can't be read.")}</div>
        )
      ) : (
        <p className="muted">
          The web app has no viewer for {doc.kind} docs yet. Agents read it with get_doc {doc.uri}.
        </p>
      )}
    </article>
  );
}
