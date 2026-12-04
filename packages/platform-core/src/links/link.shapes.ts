import { z } from "zod";

/** The most links one describe call takes. */
export const MAX_DESCRIBED_LINKS = 100;

/** Describing links (`LinkRegistry.describe`): what the web app asks to title a diagram node's links. */
export const describeLinksShape = {
  uris: z
    .array(z.string().min(1).max(2000).describe("A link, e.g. task://TASKER-12, doc://arch/overview#node=api or file://packages/scaffold-web."))
    .min(1)
    .max(MAX_DESCRIBED_LINKS)
    .describe(`The links to describe, 1 to ${MAX_DESCRIBED_LINKS}.`),
};
export type DescribeLinksInput = z.infer<z.ZodObject<typeof describeLinksShape>>;
