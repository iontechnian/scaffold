import type { EvidenceAssetDTO, EvidenceDTO } from "../api";

/** How an evidence asset can be shown now (docs/suite/evidence.md §6, decisions.md D44 (2)). */
export type EvidenceAssetState = "image" | "video" | "file" | "pending" | "failed" | "missing" | "unknown";

/**
 * What to draw for one asset: the image or video itself once its upload is ready, a placeholder
 * while it's uploading, after its upload expired, or when it no longer exists, and `unknown` when
 * the server couldn't say (Docs isn't loaded, so only the stored link is known).
 */
export function assetState(a: EvidenceAssetDTO): EvidenceAssetState {
  if (a.missing) return "missing";
  if (a.status === "pending") return "pending";
  if (a.status === "failed") return "failed";
  if (a.status !== "ready" || !a.content_url) return "unknown";
  if (a.media_type?.startsWith("image/")) return "image";
  if (a.media_type?.startsWith("video/")) return "video";
  return "file";
}

/** The placeholder's text for an asset that can't be shown. */
export const PLACEHOLDER_TEXT: Record<Exclude<EvidenceAssetState, "image" | "video" | "file">, string> = {
  pending: "Uploading…",
  failed: "Upload expired before the file was sent",
  missing: "This file no longer exists",
  unknown: "File not available",
};

/** A name for the asset: its caption, else its title or filename, else its link. */
export const assetLabel = (a: EvidenceAssetDTO) => a.caption ?? a.title ?? a.filename ?? a.asset;

/**
 * Whether a before/after pair gets the drag slider: each side is one image, both ready, of the same
 * known size, so one laid over the other lines up. Anything else is shown side by side only.
 */
export function canCompare(before: EvidenceAssetDTO[], after: EvidenceAssetDTO[]): boolean {
  if (before.length !== 1 || after.length !== 1) return false;
  const [b, a] = [before[0]!, after[0]!];
  return assetState(b) === "image" && assetState(a) === "image" && !!b.width && !!b.height && b.width === a.width && b.height === a.height;
}

/** One image the lightbox can show, labelled with where it sits in the record. */
export interface LightboxItem {
  /**
   * Which image this is, kept across rereads: the section, the side and the asset's link. The lightbox
   * remembers this, not a position, since an upload finishing adds an image before the one shown.
   */
  key: string;
  asset: EvidenceAssetDTO;
  /** e.g. "Before", "After", or the section's title. */
  label: string | null;
}

/**
 * Every ready image in a record, in reading order (each section in turn; a before/after's before
 * side, then its after side), for the lightbox to step through. Videos play inline and aren't in it.
 * The same asset used twice appears twice, since it's shown twice.
 */
export function recordImages(record: Pick<EvidenceDTO, "sections">): LightboxItem[] {
  const items: LightboxItem[] = [];
  const add = (section: string, side: string, list: EvidenceAssetDTO[], label: string | null) => {
    for (const asset of list) if (assetState(asset) === "image") items.push({ key: `${section}/${side}/${asset.asset}`, asset, label });
  };
  for (const s of record.sections) {
    if (s.kind === "before_after") {
      add(s.id, "before", s.before, s.title ? `${s.title} · Before` : "Before");
      add(s.id, "after", s.after, s.title ? `${s.title} · After` : "After");
    } else if (s.kind === "images") add(s.id, "images", s.images, s.title);
  }
  return items;
}

/** The lightbox key of an asset shown in a section: that of the item showing that very object, or null. */
export const lightboxKey = (items: LightboxItem[], asset: EvidenceAssetDTO) => items.find((i) => i.asset === asset)?.key ?? null;
