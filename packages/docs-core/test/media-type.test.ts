// DOCS-4: media types, sniffing, image dimensions and the upload limit, without a database.
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import { imageSize, maxUploadBytes, normalizeMediaType, sniffMediaType } from "../src/index.js";
import { checkMediaType, mediaTypeFor } from "../src/entities/asset/media-type.js";
import { gif, jpeg, mp4, pdf, png, svg, text, webm, webpVp8, webpVp8l, webpVp8x } from "./fixtures/files.js";

function error(fn: () => unknown): ScaffoldError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).hint).toBeTruthy();
    return err as ScaffoldError;
  }
  throw new Error("expected an error");
}

describe("media types", () => {
  it("normalizes declared types and refuses others, naming the allowed ones", () => {
    expect(normalizeMediaType("Image/PNG")).toBe("image/png");
    expect(normalizeMediaType("text/plain; charset=utf-8")).toBe("text/plain");
    expect(normalizeMediaType("image/jpg")).toBe("image/jpeg");
    const err = error(() => normalizeMediaType("text/html"));
    expect(err.code).toBe("VALIDATION");
    expect(err.hint).toContain("image/png");
    expect(mediaTypeFor(undefined, "run.LOG")).toBe("text/plain");
    expect(mediaTypeFor(undefined, "notes.md")).toBe("text/markdown");
    expect(mediaTypeFor("application/json", "x.txt")).toBe("application/json");
    expect(error(() => mediaTypeFor(undefined, "archive.zip")).hint).toContain("media_type");
  });

  it("sniffs every allowed binary type, svg and text from the first bytes", () => {
    expect(sniffMediaType(png(1, 1))).toBe("image/png");
    expect(sniffMediaType(jpeg(1, 1))).toBe("image/jpeg");
    expect(sniffMediaType(gif(1, 1))).toBe("image/gif");
    expect(sniffMediaType(webpVp8x(1, 1))).toBe("image/webp");
    expect(sniffMediaType(mp4())).toBe("video/mp4");
    expect(sniffMediaType(mp4("mp42"))).toBe("video/mp4");
    // Other ISO-BMFF files share the ftyp box: HEIC, AVIF, QuickTime and 3GP aren't mp4.
    for (const brand of ["heic", "avif", "qt  ", "3gp4"]) expect(sniffMediaType(mp4(brand))).toBe("binary");
    expect(sniffMediaType(webm())).toBe("video/webm");
    expect(sniffMediaType(pdf())).toBe("application/pdf");
    expect(sniffMediaType(svg())).toBe("image/svg+xml");
    expect(sniffMediaType(svg('﻿<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n'))).toBe("image/svg+xml");
    expect(sniffMediaType(text("# Notes\n\nhéllo"))).toBe("text");
    expect(sniffMediaType(text(""))).toBe("text");
    expect(sniffMediaType(Uint8Array.from([1, 2, 0, 4]))).toBe("binary");
    expect(sniffMediaType(Uint8Array.from([0xc3, 0x28]))).toBe("binary"); // invalid UTF-8
    // A multi-byte character cut off at the end of the head is still text.
    expect(sniffMediaType(text("héllo").subarray(0, 2))).toBe("text");
  });

  it("refuses content that doesn't match its declared type, naming what it looks like", () => {
    checkMediaType("image/png", png(1, 1));
    checkMediaType("text/plain", text("hello"));
    checkMediaType("text/plain", svg()); // served as text/plain, so it never runs
    let err = error(() => checkMediaType("image/jpeg", png(1, 1)));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain("image/png");
    expect(err.hint).toContain('"image/png"');
    err = error(() => checkMediaType("image/png", text("not an image")));
    expect(err.hint).toContain("text/plain");
    err = error(() => checkMediaType("text/plain", png(1, 1)));
    expect(err.hint).toContain('"image/png"');
    err = error(() => checkMediaType("image/svg+xml", text("<html><svg></svg></html>")));
    expect(err.message).toContain("looks like text");
    expect(error(() => checkMediaType("application/pdf", Uint8Array.from([0, 1, 2]))).message).toContain("none of the allowed types");
    expect(error(() => checkMediaType("video/mp4", mp4("heic"))).message).toContain("none of the allowed types");
  });
});

describe("image dimensions", () => {
  it("reads png, gif, jpeg and webp headers", () => {
    expect(imageSize("image/png", png(1280, 720))).toEqual({ width: 1280, height: 720 });
    expect(imageSize("image/gif", gif(320, 200))).toEqual({ width: 320, height: 200 });
    expect(imageSize("image/jpeg", jpeg(4032, 3024))).toEqual({ width: 4032, height: 3024 });
    expect(imageSize("image/jpeg", jpeg(640, 480, 20_000))).toEqual({ width: 640, height: 480 });
    expect(imageSize("image/webp", webpVp8x(2000, 1500))).toEqual({ width: 2000, height: 1500 });
    expect(imageSize("image/webp", webpVp8l(300, 400))).toEqual({ width: 300, height: 400 });
    expect(imageSize("image/webp", webpVp8(64, 48))).toEqual({ width: 64, height: 48 });
  });

  it("gives null for other types and cut-off headers", () => {
    expect(imageSize("image/svg+xml", svg())).toBeNull();
    expect(imageSize("video/mp4", mp4())).toBeNull();
    expect(imageSize("image/png", png(10, 10).subarray(0, 20))).toBeNull();
    expect(imageSize("image/jpeg", jpeg(10, 10, 1000).subarray(0, 500))).toBeNull();
    expect(imageSize("image/png", png(0, 10))).toBeNull();
    // Dimensions beyond an integer column (int4 on Postgres) are unknown rather than stored.
    expect(imageSize("image/png", png(2 ** 31, 10))).toBeNull();
    expect(imageSize("image/png", png(10, 2 ** 32 - 1))).toBeNull();
    expect(imageSize("image/png", png(2 ** 31 - 1, 1))).toEqual({ width: 2 ** 31 - 1, height: 1 });
  });
});

describe("upload limit", () => {
  it("is SCAFFOLD_MAX_UPLOAD_MB megabytes, 100 by default", () => {
    expect(maxUploadBytes({})).toBe(100 * 1024 * 1024);
    expect(maxUploadBytes({ SCAFFOLD_MAX_UPLOAD_MB: "2.5" })).toBe(2.5 * 1024 * 1024);
    expect(maxUploadBytes({ TASKER_MAX_UPLOAD_MB: "3" })).toBe(100 * 1024 * 1024); // the old name is no longer read (PLAT-21)
    for (const bad of ["0", "-1", "ten", "4096"]) expect(error(() => maxUploadBytes({ SCAFFOLD_MAX_UPLOAD_MB: bad })).hint).toContain("SCAFFOLD_MAX_UPLOAD_MB");
  });
});
