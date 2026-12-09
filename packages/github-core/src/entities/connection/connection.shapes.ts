import { z } from "zod";

/** `PUT /api/github/connection`: the token to connect with. HTTP and CLI only, never MCP (decisions.md D63). */
export const connectGitHubShape = {
  token: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe("A GitHub personal access token (fine-grained recommended) with read access to the spaces' repositories: Metadata, Pull requests, Commit statuses and Contents. Verified with GitHub, then stored encrypted; never returned."),
};
export type ConnectGitHubInput = z.infer<z.ZodObject<typeof connectGitHubShape>>;
