import { z } from "zod";

/** `PUT /api/spaces/:space/github` and `scaffold-admin github repo set`: the repo a space works against. */
export const setSpaceRepoShape = {
  repo: z
    .string()
    .trim()
    .min(3)
    .max(300)
    .describe('The GitHub repository as "owner/name" (e.g. "acme/web"), or its https://github.com/owner/name URL. Checked with GitHub through the instance\'s connection, then stored with GitHub\'s spelling.'),
};
export type SetSpaceRepoInput = z.infer<z.ZodObject<typeof setSpaceRepoShape>>;
