import { lazy, Suspense, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api, AuthRequired, type DocPage } from "../api";
import { EmbedBoundary } from "../components/docs/EmbedBoundary";
import { cachedEmbedDoc } from "../doc-embed-cache";
import { embedBlockIds } from "../diagram-blocks";
import { EMBED_ATTR, embedTarget } from "../doc-embeds";
import { EmbedFocus } from "../embed-focus";

// Loaded only when a page embeds a diagram, so React Flow and ELK stay out of the main bundle (D54 (3)).
const EmbeddedDiagram = lazy(() => import("../components/docs/EmbeddedDiagram"));

/** The doc an embedded link names, or null when it doesn't exist or can't be read (the link stays). A 401 rejects. */
function loadDoc(uri: string): Promise<DocPage | null> {
  return cachedEmbedDoc(uri, () => {
    const target = embedTarget(uri)!;
    return api.doc(target.doc, target.collection).catch((e: unknown) => {
      if (e instanceof AuthRequired) throw e;
      return null;
    });
  });
}

/**
 * A drawn diagram. `el` is the element its portal renders into; it belongs to the hook, not to the
 * rendered html, and moves into each new placeholder, so the diagram stays mounted when the html
 * is replaced.
 */
interface Slot {
  key: string;
  el: HTMLDivElement;
  uri: string;
  caption: string;
  /** Its block id on the page (docs.md §10.1). */
  block: string;
  page: DocPage;
}

interface Placeholder {
  host: HTMLElement;
  key: string;
  uri: string;
  caption: string;
  block: string;
}

/**
 * The placeholders in the rendered html, each keyed by its link and its count among the same link,
 * with its block id, also set as `data-block` so a deep link to the block can scroll to it.
 */
function placeholders(root: HTMLElement | null): Placeholder[] {
  const seen = new Map<string, number>();
  const hosts = [...(root?.querySelectorAll<HTMLElement>(`span[${EMBED_ATTR}]`) ?? [])];
  const blocks = embedBlockIds(hosts.map((host) => host.getAttribute(EMBED_ATTR)!));
  return hosts.map((host, i) => {
    const uri = host.getAttribute(EMBED_ATTR)!;
    const n = seen.get(uri) ?? 0;
    seen.set(uri, n + 1);
    host.dataset.block = blocks[i]!;
    return { host, key: `${uri} ${n}`, uri, caption: host.dataset.caption ?? "", block: blocks[i]! };
  });
}

/** Whether a deep link's block names this drawn diagram: by its block id, or by the doc's id or slug (its first embed). */
const focused = (focus: { block: string } | null, s: Slot) =>
  !!focus && (s.block === focus.block || (!/-\d+$/.test(s.block) && (focus.block === s.page.id || focus.block === s.page.slug)));

/** Shows `el` in the placeholder in place of its link (hidden, not removed, so `detach` can bring it back). */
function attach(host: HTMLElement, el: HTMLElement) {
  if (el.parentElement === host) return;
  for (const child of host.children) (child as HTMLElement).hidden = true;
  host.append(el);
  host.style.display = "block";
}

function detach(el: HTMLElement) {
  const host = el.parentElement;
  if (!host) return;
  el.remove();
  for (const child of host.children) (child as HTMLElement).hidden = false;
  host.style.display = "";
}

/**
 * Draws the diagrams a rendered markdown block embeds (`![caption](doc://...)`, a `<span data-embed>`
 * placeholder from markdown-links.ts): reads each doc and, for a diagram, shows the read-only
 * canvas in the placeholder instead of its link (a portal, so it lives in this React tree). Embeds
 * of other kinds, and docs that are missing, keep their link; one that fails to load or draw falls
 * back to it (`EmbedBoundary`). When the html changes (the doc editor's live preview, on every
 * keystroke), the diagrams already drawn move into the new placeholders before the browser paints,
 * keyed by link, so they stay mounted rather than flashing back to "Laying out…"; a doc whose
 * read is still fresh isn't read again, and a page of the same version doesn't redraw. A 401 is
 * rethrown unhandled, which App turns into the sign-in screen.
 */
export function useDocEmbeds(container: RefObject<HTMLElement | null>, html: string): ReactNode {
  const focus = useContext(EmbedFocus);
  const slots = useRef(new Map<string, Slot>());
  const [shown, setShown] = useState<Slot[]>([]);
  useLayoutEffect(() => {
    const found = placeholders(container.current);
    for (const p of found) {
      const slot = slots.current.get(p.key);
      if (slot) attach(p.host, slot.el);
    }
    if (!found.length) {
      if (slots.current.size) {
        slots.current = new Map();
        setShown([]);
      }
      return;
    }
    let live = true;
    Promise.all(found.map((p) => loadDoc(p.uri))).then(
      (pages) => {
        if (!live) return;
        const next = new Map<string, Slot>();
        found.forEach((p, i) => {
          const page = pages[i];
          const old = slots.current.get(p.key);
          if (page?.kind !== "diagram" || !page.document) {
            if (old) detach(old.el);
            return;
          }
          const slot: Slot = old
            ? { ...old, caption: p.caption, block: p.block, page: old.page.version === page.version && old.page.title === page.title ? old.page : page }
            : { key: p.key, el: document.createElement("div"), uri: p.uri, caption: p.caption, block: p.block, page };
          p.host.dataset.doc = page.id;
          attach(p.host, slot.el);
          next.set(p.key, slot);
        });
        const changed = next.size !== slots.current.size || [...next].some(([k, s]) => !sameSlot(slots.current.get(k), s));
        slots.current = next;
        if (changed) setShown([...next.values()]);
      },
      (e: unknown) => {
        if (live && e instanceof AuthRequired) throw e;
      },
    );
    return () => {
      live = false;
    };
  }, [container, html]);
  return shown.map((s) =>
    createPortal(
      <EmbedBoundary uri={s.uri} caption={s.caption}>
        <Suspense fallback={<div className="muted doc-loading">Loading the diagram…</div>}>
          <EmbeddedDiagram uri={s.uri} caption={s.caption} page={s.page} focusFragment={focused(focus, s) ? focus!.fragment : undefined} />
        </Suspense>
      </EmbedBoundary>,
      s.el,
      s.key,
    ),
  );
}

const sameSlot = (a: Slot | undefined, b: Slot) => !!a && a.el === b.el && a.caption === b.caption && a.block === b.block && a.page === b.page;
