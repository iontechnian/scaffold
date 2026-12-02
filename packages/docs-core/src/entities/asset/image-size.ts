import type { MediaType } from "./media-type.js";

/** The largest value an integer column holds (int4 on Postgres); larger dimensions are treated as unknown. */
const MAX_DIMENSION = 2_147_483_647;

export interface ImageSize {
  width: number;
  height: number;
}

/**
 * An image's dimensions read from its header, without decoding it or a native library: png, gif
 * and webp from fixed offsets, jpeg by walking its segments to the first frame header. Null for
 * other types, when the header isn't within `head` (a jpeg with a large embedded thumbnail), or
 * when a dimension is 0 or beyond an integer column (a crafted png header can claim up to 2^32-1).
 */
export function imageSize(type: MediaType, head: Uint8Array): ImageSize | null {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const fits = (n: number) => n > 0 && n <= MAX_DIMENSION;
  const ok = (size: ImageSize | null) => (size && fits(size.width) && fits(size.height) ? size : null);
  try {
    switch (type) {
      case "image/png":
        // Signature (8), IHDR length and type (8), then width and height, big-endian.
        return ok({ width: view.getUint32(16), height: view.getUint32(20) });
      case "image/gif":
        return ok({ width: view.getUint16(6, true), height: view.getUint16(8, true) });
      case "image/webp":
        return ok(webpSize(head, view));
      case "image/jpeg":
        return ok(jpegSize(head, view));
      default:
        return null;
    }
  } catch {
    return null; // a header cut off by the end of `head` (RangeError)
  }
}

function webpSize(head: Uint8Array, view: DataView): ImageSize | null {
  const chunk = String.fromCharCode(...head.subarray(12, 16));
  if (chunk === "VP8X") return { width: 1 + uint24(view, 24), height: 1 + uint24(view, 27) };
  if (chunk === "VP8L") {
    const bits = view.getUint32(21, true);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  if (chunk === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  return null;
}

const uint24 = (view: DataView, at: number) => view.getUint8(at) | (view.getUint8(at + 1) << 8) | (view.getUint8(at + 2) << 16);

/** Start-of-frame markers (baseline, progressive, ...): every SOFn but DHT (C4), JPG (C8) and DAC (CC). */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(head: Uint8Array, view: DataView): ImageSize | null {
  let at = 2; // after SOI
  while (at + 4 <= head.length) {
    if (head[at] !== 0xff) return null;
    const marker = head[at + 1]!;
    if (marker === 0xff) {
      at++; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // markers without a length
      continue;
    }
    if (SOF.has(marker)) return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    if (marker === 0xd9 || marker === 0xda) return null; // end of image, or scan data before any frame header
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}
