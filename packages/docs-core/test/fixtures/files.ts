// Minimal file headers for the media-type and image-size tests: enough bytes to be recognised, not valid images.
const bytes = (...parts: (number[] | string)[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const le16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
const le32 = (n: number) => [...le16(n & 0xffff), ...le16(n >>> 16)];

export const png = (w: number, h: number) => bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(w), be32(h), [8, 6, 0, 0, 0], [0, 0, 0, 0]);
export const gif = (w: number, h: number) => bytes("GIF89a", le16(w), le16(h), [0, 0, 0]);
/** A JFIF segment, then (optionally after a large APP1, as an EXIF thumbnail would be) the frame header. */
export const jpeg = (w: number, h: number, padding = 0) =>
  bytes(
    [0xff, 0xd8],
    [0xff, 0xe0], be16(16), "JFIF", [0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
    ...(padding ? [[0xff, 0xe1], be16(padding + 2), new Array(padding).fill(0)] : []),
    [0xff, 0xc2], be16(17), [8], be16(h), be16(w), [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
    [0xff, 0xd9],
  );
export const webpVp8x = (w: number, h: number) => bytes("RIFF", le32(22), "WEBP", "VP8X", le32(10), [0, 0, 0, 0], le24(w - 1), le24(h - 1));
export const webpVp8l = (w: number, h: number) => bytes("RIFF", le32(14), "WEBP", "VP8L", le32(5), [0x2f], le32((w - 1) | ((h - 1) << 14)));
export const webpVp8 = (w: number, h: number) => bytes("RIFF", le32(18), "WEBP", "VP8 ", le32(10), [0, 0, 0], [0x9d, 0x01, 0x2a], le16(w), le16(h));
export const mp4 = (brand = "isom") => bytes(be32(24), "ftyp", brand, [0, 0, 2, 0], "isomiso2");
export const webm = () => bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
export const pdf = () => bytes("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n");
export const svg = (prefix = "") => new TextEncoder().encode(`${prefix}<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>`);
export const text = (s: string) => new TextEncoder().encode(s);

/** An async iterable of `body` in chunks of `size` bytes, as a request body arrives. */
export async function* chunks(body: Uint8Array, size = 1000): AsyncIterable<Uint8Array> {
  for (let i = 0; i < body.length; i += size) yield body.subarray(i, i + size);
}

/** Reads a web stream to the end. */
export async function readAll(stream: ReadableStream<Uint8Array> | import("node:stream/web").ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const part of stream as AsyncIterable<Uint8Array>) parts.push(part);
  return Uint8Array.from(parts.flatMap((p) => [...p]));
}
