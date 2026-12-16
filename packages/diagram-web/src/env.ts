import type { DiagramOp } from "@scaffold/diagram-core";
import type { ReactNode } from "react";
import type { Stored } from "./editor/editor-state.js";

/** What the web app says about one link: its object's title, and whether it exists (null when the scheme isn't checked). */
export interface LinkInfo {
  title: string | null;
  exists: boolean | null;
  kind: string | null;
  /** The link's readable form, when the server gives one: a stable link the app has no screen for (`github-pr://ghp_...`) may open by it. */
  readable?: string | null;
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
    /**
     * Whether `describe` rejected because of the links themselves (the server refused one: a 400), so
     * asking for each link on its own can still title the others. Anything else (signed out, server
     * down) is not retried link by link. Without it, nothing is retried.
     */
    refusedLinks?(error: unknown): boolean;
    /** Told when titles couldn't be fetched for a reason other than the links, e.g. to ask the person to sign in. */
    onError?(error: unknown): void;
    /** The href the app opens a link at, or null when it has no screen for it (a `file://` path). */
    href(uri: string): string | null;
    /** Opens a link in the app (a plain click); false when the app can't. */
    follow(uri: string): boolean;
    /** Tasks and docs matching a search, for the editor's link picker; without it, links are typed in. */
    search?(query: string): Promise<LinkOption[]>;
  };
}

/** Something the link picker offers: a task or doc found by a search. */
export interface LinkOption {
  uri: string;
  title: string;
  /** What it is, shown beside the title: "task", "markdown", "diagram", ... */
  kind: string;
}

/**
 * How the editor reads and writes the diagram it edits (diagram.md §3): the app's API. `save` sends
 * ops against a version and resolves to the diagram after them; `isConflict` says whether a failed
 * save hit a newer version (the editor then `load`s the latest and replays its ops on it).
 */
export interface DiagramSaver {
  save(ops: readonly DiagramOp[], expectedVersion: number): Promise<Stored>;
  load(): Promise<Stored>;
  isConflict(error: unknown): boolean;
  /** A failed save in words, for the status line (and to ask the person to sign in). */
  describeError(error: unknown): string;
  /**
   * Whether the server refused a save for a reason sending it again won't fix (signed out, an op it
   * rejects): the editor then stops saving and offers to try again or take the latest. Anything else
   * (offline, a server error) is tried again after a growing delay. Without it, every failure is retried.
   */
  isRefused?(error: unknown): boolean;
  /** Told when the editor closed (Done, or the page left) with edits it couldn't save, and why. */
  onUnsaved?(problem: string): void;
}
