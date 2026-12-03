/** One declared argument of a custom prompt. MCP prompt arguments are always strings. */
export interface CustomPromptArgument {
  name: string;
  description: string | null;
  required: boolean;
}

/** A user-defined MCP prompt: a template body whose `{{arg}}` placeholders are filled per call. */
export interface CustomPromptDTO {
  id: string;
  name: string;
  title: string | null;
  description: string | null;
  arguments: CustomPromptArgument[];
  body: string;
  updated_by: string;
  updated_at: string;
}

/** A rendered custom prompt: the body with every `{{arg}}` filled in. */
export interface RenderedPromptDTO {
  name: string;
  text: string;
}
