import { invalid } from "@scaffold/platform-core";

/**
 * The media types Docs stores (docs/suite/docs.md §4): images, video, PDF and a few text formats.
 * Anything else is refused, so the server never serves content a browser would treat as a page.
 */
export const MEDIA_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "video/mp4",
  "video/webm",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** Text formats: the only ones `create_asset` takes inline, and served with `charset=utf-8`. */
export const TEXT_MEDIA_TYPES: readonly MediaType[] = ["text/plain", "text/markdown", "application/json"];
export const isTextMediaType = (type: string) => (TEXT_MEDIA_TYPES as readonly string[]).includes(type);

const ALIASES: Record<string, MediaType> = { "image/jpg": "image/jpeg", "text/x-markdown": "text/markdown", "image/svg": "image/svg+xml" };

const BY_EXTENSION: Record<string, MediaType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf",
  txt: "text/plain",
  log: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  json: "application/json",
};

const ALLOWED_HINT = `Allowed media types: ${MEDIA_TYPES.join(", ")}.`;

/** A declared media type, lowercased and without parameters (`; charset=...`); VALIDATION naming the allowed ones otherwise. */
export function normalizeMediaType(raw: string): MediaType {
  const type = raw.split(";")[0]!.trim().toLowerCase();
  const known = (MEDIA_TYPES as readonly string[]).includes(type) ? (type as MediaType) : ALIASES[type];
  if (!known) throw invalid(`Media type "${raw}" isn't accepted.`, ALLOWED_HINT);
  return known;
}

/** The media type a filename's extension names, or null when it names none of the allowed types. */
export function mediaTypeFromFilename(filename: string): MediaType | null {
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? null : (BY_EXTENSION[filename.slice(dot + 1).toLowerCase()] ?? null);
}

/** The declared media type, or the one the filename's extension names; VALIDATION when neither gives one. */
export function mediaTypeFor(declared: string | undefined, filename: string): MediaType {
  if (declared !== undefined) return normalizeMediaType(declared);
  const guessed = mediaTypeFromFilename(filename);
  if (!guessed) throw invalid(`Can't tell the media type of "${filename}" from its name.`, `Pass \`media_type\`. ${ALLOWED_HINT}`);
  return guessed;
}

/** What the first bytes of some content look like: one of the binary types, SVG, other text, or unknown binary. */
export type Sniffed = MediaType | "text" | "binary";

/**
 * Major brands of the ISO base media files served as video/mp4. Other ISO-BMFF files share the
 * `ftyp` box (HEIC and AVIF images, QuickTime, 3GP) and are refused as unknown binary.
 */
const MP4_BRANDS = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso8", "iso9", "mp41", "mp42", "avc1", "dash", "mmp4", "msnv", "M4V ", "M4VH", "M4VP", "f4v "]);

const startsWith = (head: Uint8Array, bytes: readonly number[], at = 0) => bytes.every((b, i) => head[at + i] === b);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/**
 * Sniffs the first bytes of some content (64 KiB is plenty): the signatures of the binary types
 * (png, jpeg, gif, webp, mp4 by its major brand, webm, pdf), else text when it has no NUL byte and is valid UTF-8 (SVG
 * when it opens with an `<svg` element), else unknown binary.
 */
export function sniffMediaType(head: Uint8Array): Sniffed {
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(head, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(head, ascii("GIF87a")) || startsWith(head, ascii("GIF89a"))) return "image/gif";
  if (startsWith(head, ascii("RIFF")) && startsWith(head, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(head, ascii("ftyp"), 4)) return MP4_BRANDS.has(String.fromCharCode(...head.subarray(8, 12))) ? "video/mp4" : "binary";
  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (startsWith(head, ascii("%PDF-"))) return "application/pdf";
  if (head.includes(0)) return "binary";
  let text: string;
  try {
    // `stream: true` tolerates a character cut off at the end of the head.
    text = new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
  } catch {
    return "binary";
  }
  return SVG_START.test(text) ? "image/svg+xml" : "text";
}

/** An SVG document: an optional BOM, XML declaration, comments and doctype, then an `<svg` element. */
const SVG_START = /^﻿?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE\s+svg[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>/]/i;

/**
 * Checks content against its declared type by its first bytes; VALIDATION with a hint naming what
 * it looks like otherwise. Text types take any text (an SVG included: it is served as the declared
 * text type, so it never runs); SVG must open with an `<svg` element; binary types must match their signature.
 */
export function checkMediaType(declared: MediaType, head: Uint8Array): void {
  const sniffed = sniffMediaType(head);
  const ok = isTextMediaType(declared) ? sniffed === "text" || sniffed === "image/svg+xml" : sniffed === declared;
  if (ok) return;
  const looks =
    sniffed === "binary"
      ? "binary data of none of the allowed types"
      : sniffed === "text"
        ? "text"
        : sniffed;
  const hint =
    sniffed === "binary"
      ? `Check that you sent the right file. ${ALLOWED_HINT}`
      : sniffed === "text"
        ? `Declare a text type (${TEXT_MEDIA_TYPES.join(", ")}), or check that you sent the right file.`
        : `Declare media_type "${sniffed}", or check that you sent the right file.`;
  throw invalid(`The content was declared as ${declared} but looks like ${looks}.`, hint, { declared, detected: sniffed });
}
