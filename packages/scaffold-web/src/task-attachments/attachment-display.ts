import type { TaskAttachment } from "../api";

/** An image the browser can show as a thumbnail (scaled by the browser, decisions.md D36). */
export function thumbnailUrl(a: TaskAttachment): string | null {
  return !a.missing && a.content_url && a.media_type?.startsWith("image/") ? a.content_url : null;
}

/** The icon for an attachment without a thumbnail. */
export function attachmentIcon(a: TaskAttachment): string {
  if (a.missing) return "x";
  const type = a.media_type ?? "";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (a.kind === "asset" || a.kind === "file") return "clip";
  return "doc";
}

/** What an attachment is called: its title, else the last part of its link. */
export function attachmentName(a: TaskAttachment): string {
  return a.title ?? a.uri.replace(/^[a-z]+:\/\//, "");
}
