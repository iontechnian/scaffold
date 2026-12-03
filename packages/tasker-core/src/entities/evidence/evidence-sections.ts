import type { LinkDescription } from "@scaffold/platform-core";
import type { EvidenceAssetInfo } from "./asset.port.js";
import type { EvidenceAssetDTO, EvidenceSectionDTO } from "./evidence.dto.js";
import { type AssetRefInput, type EvidenceSectionInput, TEST_OUTPUT_LIMIT_BYTES } from "./evidence-section-kind.js";
import type { EvidenceSectionsTable } from "./evidence.table.js";

/**
 * Pure helpers for evidence sections: the links they reference, the body stored per kind, the DTO
 * read back, and the one-line description activity entries and history lines use.
 */

/** `ast_...` becomes `asset://ast_...`; anything else is left for the AssetPort to check. */
export function assetLinkOf(ref: string): string {
  const r = ref.trim();
  return /^ast_[0-9a-z]+$/.test(r) ? `asset://${r}` : r;
}

/** A stored asset ref (the body's form). */
interface StoredAssetRef {
  asset: string;
  caption?: string;
}

/** Every asset link the sections reference, normalized, each once. */
export function assetLinksOf(sections: readonly { kind: string; [k: string]: unknown }[]): string[] {
  const out = new Set<string>();
  const add = (refs: unknown) => {
    for (const r of (refs as StoredAssetRef[] | undefined) ?? []) out.add(assetLinkOf(r.asset));
  };
  for (const s of sections) {
    if (s.kind === "before_after") (add(s.before), add(s.after));
    else if (s.kind === "images") add(s.images);
    else if (s.kind === "test_run" && typeof s.output_asset === "string") out.add(assetLinkOf(s.output_asset));
  }
  return [...out];
}

/** Every link section's url. */
export function linkUrlsOf(sections: readonly { kind: string; [k: string]: unknown }[]): string[] {
  return [...new Set(sections.filter((s) => s.kind === "link").map((s) => String(s.url).trim()))];
}

/** Keeps the last `limit` bytes of UTF-8 text, never splitting a character. */
export function tailBytes(text: string, limit = TEST_OUTPUT_LIMIT_BYTES): { text: string; truncated: boolean } {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= limit) return { text, truncated: false };
  let start = bytes.length - limit;
  // Skip continuation bytes (10xxxxxx) so the cut lands on a character boundary.
  while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start++;
  return { text: bytes.subarray(start).toString("utf8"), truncated: true };
}

const refs = (list: AssetRefInput[]): StoredAssetRef[] => list.map((r) => ({ asset: assetLinkOf(r.asset), ...(r.caption ? { caption: r.caption } : {}) }));

/**
 * The JSON body stored for a section (without `kind` and `title`, which are columns). Asset links
 * are normalized, link urls replaced by their stable form (`stableLinks`), and test output cut to
 * its last 64 KB.
 */
export function storedBody(section: EvidenceSectionInput, stableLinks: ReadonlyMap<string, string>): Record<string, unknown> {
  switch (section.kind) {
    case "before_after":
      return { before: refs(section.before), after: refs(section.after), caption: section.caption ?? null };
    case "images":
      return { images: refs(section.images), caption: section.caption ?? null };
    case "test_run": {
      const out = section.output === undefined ? null : tailBytes(section.output);
      return {
        command: section.command,
        passed: section.passed,
        exit_code: section.exit_code ?? null,
        summary: section.summary ?? null,
        output: out?.text ?? null,
        output_truncated: out?.truncated ?? false,
        output_asset: section.output_asset ? assetLinkOf(section.output_asset) : null,
      };
    }
    case "note":
      return { markdown: section.markdown };
    case "link": {
      const url = section.url.trim();
      return { url: stableLinks.get(url) ?? url, label: section.label ?? null };
    }
  }
}

/** What a section shows of an asset: its stored ref plus Docs' current info, when known. */
export function assetDto(ref: StoredAssetRef, assets: ReadonlyMap<string, EvidenceAssetInfo | null> | null): EvidenceAssetDTO {
  const info = assets?.get(ref.asset);
  const base: EvidenceAssetDTO = {
    asset: ref.asset,
    caption: ref.caption ?? null,
    status: info?.status ?? null,
    media_type: info?.media_type ?? null,
    filename: info?.filename ?? null,
    title: info?.title ?? null,
    width: info?.width ?? null,
    height: info?.height ?? null,
    content_url: info?.content_url ?? null,
  };
  return info === null ? { ...base, missing: true } : base;
}

/** A stored section read back as its DTO. `assets` is null when no AssetPort is loaded. */
export function sectionDto(
  row: EvidenceSectionsTable,
  assets: ReadonlyMap<string, EvidenceAssetInfo | null> | null,
  links: ReadonlyMap<string, LinkDescription>,
): EvidenceSectionDTO {
  const b = JSON.parse(row.body) as Record<string, any>;
  const base = { id: row.id, title: row.title };
  const list = (v: StoredAssetRef[]) => v.map((r) => assetDto(r, assets));
  switch (row.kind) {
    case "before_after":
      return { ...base, kind: "before_after", before: list(b.before), after: list(b.after), caption: b.caption ?? null };
    case "images":
      return { ...base, kind: "images", images: list(b.images), caption: b.caption ?? null };
    case "test_run":
      return {
        ...base,
        kind: "test_run",
        command: b.command,
        passed: b.passed === true,
        exit_code: b.exit_code ?? null,
        summary: b.summary ?? null,
        output: b.output ?? null,
        output_truncated: b.output_truncated === true,
        output_asset: b.output_asset ? assetDto({ asset: b.output_asset }, assets) : null,
      };
    case "note":
      return { ...base, kind: "note", markdown: b.markdown };
    default: {
      const d = links.get(b.url);
      const missing = d?.exists === false;
      return { ...base, kind: "link", url: d?.readable ?? b.url, label: b.label ?? null, link_title: d?.title ?? null, ...(missing ? { missing: true as const } : {}) };
    }
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The sections in a few words, for activity entries and history lines:
 * "2 before/after, 1 test run (passed), 1 note".
 */
export function describeSections(sections: readonly { kind: string; [k: string]: unknown }[]): string {
  const count = (kind: string) => sections.filter((s) => s.kind === kind);
  const parts: string[] = [];
  const ba = count("before_after").length;
  if (ba) parts.push(`${ba} before/after`);
  const images = count("images").reduce((n, s) => n + ((s.images as unknown[]) ?? []).length, 0);
  if (images) parts.push(plural(images, "image"));
  const runs = count("test_run");
  if (runs.length) {
    const passed = runs.filter((r) => r.passed === true).length;
    const result = passed === runs.length ? "passed" : passed === 0 ? (runs.length === 1 ? "failed" : "all failed") : `${passed} passed, ${runs.length - passed} failed`;
    parts.push(`${plural(runs.length, "test run")} (${result})`);
  }
  const notes = count("note").length;
  if (notes) parts.push(plural(notes, "note"));
  const links = count("link").length;
  if (links) parts.push(plural(links, "link"));
  return parts.join(", ");
}
