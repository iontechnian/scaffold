import { z } from "zod";

export const createListShape = {
  space: z.string().describe("Space key (e.g. \"WEB\"), name, or id."),
  name: z.string().min(1).max(80),
  description: z.string().optional(),
};

export type CreateListInput = z.infer<z.ZodObject<typeof createListShape>>;
