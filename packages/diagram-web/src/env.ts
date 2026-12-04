import type { ReactNode } from "react";

/** What the web app says about one link: its object's title, and whether it exists (null when the scheme isn't checked). */
export interface LinkInfo {
  title: string | null;
  exists: boolean | null;
  kind: string | null;
}

/**
 * What the canvas needs from the app it runs in, so diagram-web knows nothing of routes, the API or
 * the markdown renderer: the app passes its own (scaffold-web's `links.ts` table and `Markdown`).
 */
export interface DiagramEnv {
  /** Renders a description (markdown) the way the app renders markdown elsewhere. */
  renderMarkdown(text: string): ReactNode;
  links: {
    /** Titles for links, keyed by the URI as given. May reject; the inspector then shows the URIs. */
    describe(uris: readonly string[]): Promise<Record<string, LinkInfo>>;
    /** The href the app opens a link at, or null when it has no screen for it (a `file://` path). */
    href(uri: string): string | null;
    /** Opens a link in the app (a plain click); false when the app can't. */
    follow(uri: string): boolean;
  };
}
