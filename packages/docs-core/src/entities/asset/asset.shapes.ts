import { z } from "zod";
import { MAX_INLINE_TEXT_BYTES } from "./asset-limits.js";
import { TEXT_MEDIA_TYPES } from "./media-type.js";

export const assetRef = z.string().min(1).describe('The asset: its link ("asset://ast_...") or id ("ast_...").');

const filename = z
  .string()
  .min(1)
  .max(255)
  .describe('The file\'s name, e.g. "test-run.log". Its extension gives the media type when `media_type` is left out.');

const title = z.string().min(1).max(300).describe("Optional title shown instead of the filename.");

/** `create_asset`: a small text file sent inline. Binary files are uploaded, never sent inline. */
export const createAssetShape = {
  text: z
    .string()
    .describe(`The file's whole content as text, at most ${MAX_INLINE_TEXT_BYTES / 1024} KB of UTF-8 (logs, test output, notes). Binary content isn't accepted inline.`),
  filename,
  media_type: z
    .string()
    .optional()
    .describe(`One of ${TEXT_MEDIA_TYPES.join(", ")}. Omit to take it from the filename's extension (.txt and .log are text/plain, .md text/markdown, .json application/json).`),
  title: title.optional(),
};

export const getAssetShape = {
  asset: assetRef,
};

/** Several assets' metadata at once (the web app reads the assets a page embeds in one request). */
export const getAssetsShape = {
  assets: z.array(assetRef).min(1).max(100).describe("The assets to read, by link or id; at most 100. Ones that don't exist are left out of the result."),
};

export type CreateAssetInput = z.infer<z.ZodObject<typeof createAssetShape>>;
export type GetAssetInput = z.infer<z.ZodObject<typeof getAssetShape>>;
export type GetAssetsInput = z.infer<z.ZodObject<typeof getAssetsShape>>;

/** What `AssetService.createFromStream` takes besides the bytes (the upload flow, DOCS-6, and the web app). */
export interface CreateAssetFromStreamInput {
  filename: string;
  /** Declared media type; omitted, it comes from the filename's extension. Checked against the content either way. */
  media_type?: string;
  title?: string;
}
