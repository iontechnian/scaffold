import { lazy, Suspense, useEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api, AuthRequired, type DocPage } from "../api";
import { EMBED_ATTR, embedTarget } from "../doc-embeds";

// Loaded only when a page embeds a diagram, so React Flow and ELK stay out of the main bundle (D54 (3)).
const EmbeddedDiagram = lazy(() => import("../components/docs/EmbeddedDiagram"));

/** A doc read stays fresh this long, so re-rendering a comment list doesn't read every embed again. */
const FRESH_MS = 15_000;
const cache = new Map<string, { page: Promise<DocPage | null>; at: number }>();

/** The doc an embedded link names, or null when it doesn't exist or can't be read (the link stays). A 401 rejects. */
function loadDoc(uri: string): Promise<DocPage | null> {
  const hit = cache.get(uri);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.page;
  const target = embedTarget(uri)!;
  const page = api.doc(target.doc, target.collection).catch((e: unknown) => {
    cache.delete(uri);
    if (e instanceof AuthRequired) throw e;
    return null;
  });
  cache.set(uri, { page, at: Date.now() });
  return page;
}

interface Drawn {
  host: HTMLElement;
  uri: string;
  caption: string;
  page: DocPage;
}

/**
 * Draws the diagrams a rendered markdown block embeds (`![caption](doc://...)`, a `<span data-embed>`
 * placeholder from markdown-links.ts): reads each doc once and, for a diagram, replaces the
 * placeholder's link with the read-only canvas (a portal, so it lives in this React tree). Embeds
 * of other kinds, and docs that are missing, keep their link. Runs again when the rendered `html`
 * changes; a 401 is rethrown unhandled, which App turns into the sign-in screen.
 */
export function useDocEmbeds(container: RefObject<HTMLElement | null>, html: string): ReactNode {
  const [drawn, setDrawn] = useState<{ html: string; embeds: Drawn[] } | null>(null);
  useEffect(() => {
    const hosts = [...(container.current?.querySelectorAll<HTMLElement>(`span[${EMBED_ATTR}]`) ?? [])];
    if (!hosts.length) return;
    let live = true;
    Promise.all(hosts.map((host) => loadDoc(host.getAttribute(EMBED_ATTR)!))).then(
      (pages) => {
        if (!live) return;
        const embeds = hosts.flatMap((host, i) => {
          const page = pages[i];
          if (page?.kind !== "diagram" || !page.document) return [];
          host.replaceChildren();
          host.style.display = "block";
          return [{ host, uri: host.getAttribute(EMBED_ATTR)!, caption: host.dataset.caption ?? "", page }];
        });
        setDrawn({ html, embeds });
      },
      (e: unknown) => {
        if (live && e instanceof AuthRequired) throw e;
      },
    );
    return () => {
      live = false;
    };
  }, [container, html]);
  if (drawn?.html !== html) return null;
  return drawn.embeds.map((d, i) =>
    createPortal(
      <Suspense fallback={<div className="muted doc-loading">Loading the diagram…</div>}>
        <EmbeddedDiagram uri={d.uri} caption={d.caption} page={d.page} />
      </Suspense>,
      d.host,
      `${i}:${d.uri}`,
    ),
  );
}
