import type { AttachInput, AttachmentDTO, DetachInput, ReorderAttachmentsInput } from "@scaffold/docs-core";
import { enc, req } from "./client";

/**
 * A task's attachments (docs/suite/docs.md §7). The drawer reads them from the task itself
 * (`TaskDetail.attachments`, with signed `content_url`s); these change them. `subject` is the task's
 * ref or link, `target` a doc or asset link.
 */
export const attachmentApi = {
  /** The subject's attachments as the server has them now (the drawer reads the task instead; a reorder the server refused rereads this). */
  attachments: (subject: string) => req<AttachmentDTO[]>("GET", `/api/attachments?subject=${enc(subject)}`),
  attach: (input: AttachInput) => req<AttachmentDTO>("POST", "/api/attachments", input),
  detach: ({ subject, target }: DetachInput) => req<AttachmentDTO>("DELETE", `/api/attachments?subject=${enc(subject)}&target=${enc(target)}`),
  /** `order` lists every attachment of the subject once, by id, first to last. */
  reorderAttachments: (input: ReorderAttachmentsInput) => req<AttachmentDTO[]>("PUT", "/api/attachments/order", input),
};
