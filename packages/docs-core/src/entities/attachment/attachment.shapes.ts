import { z } from "zod";

/** At most this many attachments per subject, so `reorder`'s `order` can always list them all. */
export const MAX_ATTACHMENTS_PER_SUBJECT = 500;

const subject = z
  .string()
  .min(1)
  .describe(
    'What the attachment is on: a task, by its ref ("TASKER-12") or link ("task://TASKER-12"), or a list such as a milestone, by its link ("list://TASKER/Beta launch" or "list://lst_...").',
  );

const target = z
  .string()
  .min(1)
  .describe(
    'The doc or file to attach: a doc link ("doc://arch/system-overview", or its stable form "doc://arch/doc_..."), or an asset link ("asset://ast_...", as create_asset returned it). Whole docs only: no "#section".',
  );

export const attachShape = {
  subject,
  target,
  note: z.string().max(2000).optional().describe("Why it is attached, shown next to it, e.g. \"design this task implements\"."),
};

export const detachShape = { subject, target };

export const listAttachmentsShape = { subject };

export const reorderAttachmentsShape = {
  subject,
  order: z
    .array(z.string().min(1))
    .min(1)
    .max(MAX_ATTACHMENTS_PER_SUBJECT)
    .describe("Every attachment of the subject, as attachment ids (att_...) in the new order, first to last."),
};

export type AttachInput = z.infer<z.ZodObject<typeof attachShape>>;
export type DetachInput = z.infer<z.ZodObject<typeof detachShape>>;
export type ListAttachmentsInput = z.infer<z.ZodObject<typeof listAttachmentsShape>>;
export type ReorderAttachmentsInput = z.infer<z.ZodObject<typeof reorderAttachmentsShape>>;
