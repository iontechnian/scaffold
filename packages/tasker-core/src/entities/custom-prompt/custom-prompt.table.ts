export interface CustomPromptsTable {
  id: string;
  /** The prompt's MCP name, e.g. `triage_bug`; unique. */
  name: string;
  title: string | null;
  description: string | null;
  /** JSON text: `[{ name, description, required }]` (`CustomPromptArgument[]`). */
  arguments: string;
  body: string;
  updated_by: string;
  updated_at: string;
}
