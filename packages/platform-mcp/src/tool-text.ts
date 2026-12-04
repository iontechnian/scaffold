/**
 * A tool result that is already text for agents to read (Diagram's outline), returned by `run` as it
 * is instead of serialized as JSON, where its line breaks would come back escaped. Wrap a string in
 * it in the tool's handler: `run(async (s, a) => new ToolText(await s.services.diagrams.getDiagram(a)))`.
 */
export class ToolText {
  constructor(readonly text: string) {}
}
