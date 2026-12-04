/** What `DiagramDocCreator.createDoc` is given: a `create_doc` of kind "diagram" with its content. */
export interface DiagramDocCreateInput {
  collection: string;
  title: string;
  parent?: string;
  slug?: string;
  kind: "diagram";
  /** The diagram document as JSON. */
  content: string;
}

/**
 * How `DiagramService.createDiagram` creates the doc (decisions.md D55): Docs' scoped `DocService`
 * (`svc.services.docs`), which the adapter passes in, since a module's services for a scope can't
 * reach another module's. Docs picks the slug and position, checks the content through the diagram
 * kind and logs `doc_created`. Declared here, by the module that needs it; `DocService` matches it
 * structurally.
 */
export interface DiagramDocCreator {
  createDoc(input: DiagramDocCreateInput): Promise<{ uri: string; stable_uri: string; title: string; version: number }>;
}
