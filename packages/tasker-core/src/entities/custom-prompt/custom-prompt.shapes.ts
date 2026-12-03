import { z } from "zod";

export const customPromptArgumentShape = {
  name: z.string().describe("Argument name, used as {{name}} in the body: lowercase letters, digits and underscores, starting with a letter."),
  description: z.string().max(500).nullish().describe("What the caller should pass, shown by MCP clients."),
  required: z.boolean().optional().describe("Whether the argument must be given (default false; a missing optional argument renders empty)."),
};

export const setCustomPromptShape = {
  name: z.string().describe('Prompt name as MCP clients list it, e.g. "triage_bug": 2 to 40 lowercase letters, digits or underscores, starting with a letter. Not a built-in name (plan_goal, review_task).'),
  title: z.string().max(200).nullish().describe("Human-readable title clients show."),
  description: z.string().max(1000).nullish().describe("What the prompt does, shown by clients."),
  arguments: z.array(z.object(customPromptArgumentShape)).max(20).describe("Declared arguments; each must appear in the body as {{name}}."),
  body: z.string().describe("The prompt text (max 20000 characters). Placeholders {{name}} are replaced by the arguments' values."),
};
export type SetCustomPromptInput = z.infer<z.ZodObject<typeof setCustomPromptShape>>;
export type CustomPromptArgumentInput = z.infer<z.ZodObject<typeof customPromptArgumentShape>>;
