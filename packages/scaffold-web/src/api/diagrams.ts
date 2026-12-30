import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-web";
import { forgetEmbedDoc } from "../doc-embed-cache";
import { enc, req } from "./client";
import type { DocPage } from "./types";

/** What a diagram edit returns (diagram-core's `DiagramEditDTO`): the diagram after the ops and its new version. */
export interface DiagramEdit {
  uri: string;
  version: number;
  changed: boolean;
  summary: string | null;
  document: DiagramDocument;
}

/** What creating a diagram for a page returns (docs-core's `OwnedDocCreatedDTO`): the diagram and the markdown embedding it. */
export type OwnedDiagramCreated = DocPage & { embed: string; embedded: boolean; page: string; page_version: number };

export const diagramApi = {
  /**
   * Draws a new, empty diagram for a markdown page (by id), owned by it (docs.md §10.4). With
   * `embed: false` the page is left as it is (its version too), and the caller puts the returned
   * `embed` in the text: the editor's Insert > Diagram.
   */
  createPageDiagram: (page: string, title: string) =>
    req<OwnedDiagramCreated>("POST", "/api/diagrams", { page, title, embed: false }),
  /**
   * Applies the canvas's ops to a diagram doc (by id), all or nothing, against the version they were
   * made on: a newer version is a CONFLICT (ApiError code), and the editor re-reads and replays.
   * Pages embedding the diagram read it again afterwards rather than from the embed cache (D57).
   */
  applyDiagramOps: (doc: string, ops: readonly DiagramOp[], expectedVersion: number) =>
    req<DiagramEdit>("POST", `/api/diagrams/${enc(doc)}/ops`, { ops, expected_version: expectedVersion }).finally(() => forgetEmbedDoc(doc)),
};
