// Story fixtures: a task's attachments (get_task's `attachments`) and the docs the picker finds.
import type { AttachmentDTO, DocSearchHit, TaskAttachment } from "../../api";
import { screenshotUrl } from "./docs";

const at = "2026-12-07T12:00:00.000Z";

export function attachment(patch: Partial<TaskAttachment> & Pick<TaskAttachment, "id" | "uri" | "kind">): TaskAttachment {
  return { title: null, media_type: null, content_url: null, note: null, position: 0, created_by: "sam", created_at: at, ...patch };
}

/** A screenshot attached directly, a markdown page with a note, a diagram, a log file, and a doc that was deleted. */
export const attachments: TaskAttachment[] = [
  attachment({ id: "att_1", uri: "asset://ast_1", kind: "asset", title: "Sign-in screen", media_type: "image/svg+xml", content_url: screenshotUrl, created_by: "claude-code" }),
  attachment({ id: "att_2", uri: "doc://arch/auth", kind: "markdown", title: "Authentication", note: "How the magic link is signed", position: 1 }),
  attachment({ id: "att_3", uri: "doc://arch/system-overview", kind: "diagram", title: "System overview", position: 2 }),
  attachment({ id: "att_4", uri: "asset://ast_log", kind: "asset", title: null, media_type: "text/plain", content_url: "data:text/plain,ok", position: 3, created_by: "claude-code" }),
  attachment({ id: "att_5", uri: "doc://arch/old-auth", kind: "doc", title: null, position: 4, missing: true }),
];

export function docSearchHit(patch: Partial<DocSearchHit> & Pick<DocSearchHit, "uri" | "title">): DocSearchHit {
  const slug = patch.uri.split("/").pop()!;
  const collection = patch.uri.replace(/^doc:\/\//, "").split("/")[0]!;
  return { id: `doc_${slug}`, collection, stable_uri: `doc://${collection}/doc_${slug}`, kind: "markdown", title_match: true, section: null, snippet: null, version: 1, updated_at: at, ...patch };
}

/** What a search for "auth" finds: Authentication (already attached above) and a runbook. */
export const docSearchHits: DocSearchHit[] = [
  docSearchHit({ uri: "doc://arch/auth", title: "Authentication" }),
  docSearchHit({ uri: "doc://runbooks/sign-in-outage", title: "Sign-in outage", title_match: false, snippet: "When auth fails for everyone…" }),
];

/** A task's attachments as the attachments API returns them (`api.attachments`, `api.attach`, a reorder). */
export const attachmentDTO = (a: TaskAttachment, subject = "task://WEB-2"): AttachmentDTO => ({ ...a, subject });
