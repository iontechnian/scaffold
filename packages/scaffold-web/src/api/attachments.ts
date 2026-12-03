import type { AttachInput, AttachmentDTO, DetachInput, ReorderAttachmentsInput } from "@scaffold/docs-core";
import { enc, req } from "./client";

/**
 * A task's attachments (docs/suite/docs.md §7). The drawer reads them from the task itself
 * (`TaskDetail.attachments`, with signed `content_url`s); these change them. `subject` is the task's
 * ref or link, `target` a doc or asset link.
 */
export const attachmentApi = {
  attach: (input: AttachInput) => req<AttachmentDTO>("POST", "/api/attachments", input),
  detach: ({ subject, target }: DetachInput) => req<AttachmentDTO>("DELETE", `/api/attachments?subject=${enc(subject)}&target=${enc(target)}`),
  /** `order` lists every attachment of the subject once, by id, first to last. */
  reorderAttachments: (input: ReorderAttachmentsInput) => req<AttachmentDTO[]>("PUT", "/api/attachments/order", input),
};
