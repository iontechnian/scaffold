import type { Db } from "@scaffold/platform-core";

/** A doc as Diagram reads it through the `DiagramDocsPort`: enough to check, edit and log it. */
export interface DiagramDocRow {
  /** `doc_...` */
  id: string;
  /** The readable link, `doc://arch/system-overview`. */
  uri: string;
  /** The stable link, `doc://arch/doc_...`, which activity entries are stored under. */
  stable_uri: string;
  title: string;
  /** The doc's kind; Diagram edits only `diagram` docs. */
  kind: string;
  /** The stored content: a diagram's JSON text. */
  content: string | null;
  version: number;
  updated_at: string;
}

/**
 * What Diagram needs from Docs to edit a diagram's content (docs/suite/diagram.md §1: "it reaches
 * Docs through `needs`"; decisions.md D5, D53). Declared here, by the module that needs it; docs-core's
 * `DocsContentPort` matches it structurally and the server's composition passes it in through
 * `DiagramNeeds.docs`. Stateless, so one instance serves every scope; both methods run on the
 * caller's executor, so `DiagramService` reads, checks and writes in one transaction and logs its own
 * activity entry there.
 */
export interface DiagramDocsPort {
  /**
   * A doc by reference (`doc://arch/overview`, `arch/overview`, `doc_...`), with NOT_FOUND (and a
   * hint) when there is none and VALIDATION for a malformed reference.
   */
  read(db: Db<any>, ref: string): Promise<DiagramDocRow>;
  /**
   * Replaces the doc's content and bumps its version to `version + 1`, only if it is still at
   * `version` (false otherwise: someone else wrote it in between), recording who and when.
   */
  writeContent(db: Db<any>, write: { id: string; version: number; content: string; updated_by: string; updated_at: string }): Promise<boolean>;
}
