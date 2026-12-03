import { z } from "zod";

/**
 * The kinds of evidence section (docs/suite/evidence.md §3), one zod schema each. Adding a kind is
 * one schema here (plus its line in `sectionInput` and its DTO in evidence.dto.ts) and one viewer
 * component in the web app. Bodies are stored as JSON text in `evidence_sections.body`.
 */
export const EVIDENCE_SECTION_KINDS = ["before_after", "images", "test_run", "note", "link"] as const;
export type EvidenceSectionKind = (typeof EVIDENCE_SECTION_KINDS)[number];

/** test_run output is kept to its last 64 KiB (UTF-8 bytes); the full log can go in `output_asset`. */
export const TEST_OUTPUT_LIMIT_BYTES = 64 * 1024;
/** At most this many assets in one before/after side or one images section. */
export const MAX_ASSETS_PER_LIST = 20;
/** At most this many sections in one record. */
export const MAX_SECTIONS = 50;

const assetLink = z
  .string()
  .min(1)
  .max(200)
  .describe('An asset link "asset://ast_..." (from request_upload, upload_file or create_asset); a bare "ast_..." id works too. Pending uploads are fine.');

export const assetRefShape = z.object({
  asset: assetLink,
  caption: z.string().max(500).optional().describe("What this image or video shows."),
});

const caption = z.string().max(1000).optional().describe("What the section shows, in a sentence.");
const assetList = (what: string) => z.array(assetRefShape).min(1).max(MAX_ASSETS_PER_LIST).describe(what);
const sectionTitle = z.string().max(200).optional().describe("Optional heading for the section.");

export const beforeAfterSection = z.object({
  kind: z.literal("before_after").describe("Before/after screenshots or videos of the same views."),
  title: sectionTitle,
  before: assetList("Screenshots or videos of how it was before the change (images or videos)."),
  after: assetList("The same views after the change."),
  caption,
});

export const imagesSection = z.object({
  kind: z.literal("images").describe("Screenshots or videos."),
  title: sectionTitle,
  images: assetList("Screenshots or videos (images or videos)."),
  caption,
});

export const testRunSection = z.object({
  kind: z.literal("test_run").describe("A command that was run and its result."),
  title: sectionTitle,
  command: z.string().min(1).max(2000).describe('The command that was run, e.g. "npm test".'),
  passed: z.boolean().describe("Whether the run passed."),
  exit_code: z.number().int().optional().describe("The command's exit code."),
  summary: z.string().max(500).optional().describe('The result in a line, e.g. "142 passed, 0 failed".'),
  output: z
    .string()
    .max(4_000_000)
    .optional()
    .describe("The run's output (or its tail). Only the last 64 KB is kept; put a full log in output_asset."),
  output_asset: assetLink.optional().describe('An asset "asset://ast_..." holding the full log, e.g. uploaded with request_upload.'),
});

export const noteSection = z.object({
  kind: z.literal("note").describe("Markdown notes for the reviewer."),
  title: sectionTitle,
  markdown: z.string().min(1).max(20000).describe("Markdown: what was checked and how, caveats, anything a reviewer should know."),
});

export const linkSection = z.object({
  kind: z.literal("link").describe("A link to a PR, task, doc, file or asset."),
  title: sectionTitle,
  url: z
    .string()
    .min(1)
    .max(2000)
    .describe("Any link: a PR (https://...), a task (task://WEB-12), a doc (doc://arch/overview), a file (file://src/app.ts#L10-L20), an asset."),
  label: z.string().max(200).optional().describe("Text to show for the link; defaults to the linked object's title."),
});

/** One section of an evidence record, as add_evidence and update_evidence take it. */
export const sectionInput = z
  .discriminatedUnion("kind", [beforeAfterSection, imagesSection, testRunSection, noteSection, linkSection])
  .describe(
    "One section, picked by `kind`: before_after (before/after screenshots), images, test_run (command, passed, summary, output), note (markdown) or link (url).",
  );

export type EvidenceSectionInput = z.infer<typeof sectionInput>;
export type AssetRefInput = z.infer<typeof assetRefShape>;
